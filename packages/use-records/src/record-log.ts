import {
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { ParsedRecord, RecordProblem } from "./use-record.ts";

type CappedRead =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "oversized" };

type FolderModePolicy = "private" | "preserve-existing";

type MakeFolderOptions = {
  readonly existingMode?: FolderModePolicy;
};

export type RecordFiles = {
  readonly makeFolder: (
    folder: string,
    options?: MakeFolderOptions,
  ) => readonly string[];
  readonly writeNew: (path: string, text: string) => void;
  readonly rename: (from: string, to: string) => void;
  readonly syncFolder: (folder: string) => void;
  readonly names: (folder: string) => readonly string[] | null;
  readonly readCapped: (path: string, maxBytes: number) => CappedRead;
};

type AppendResult =
  | { readonly kind: "appended"; readonly path: string }
  | {
      readonly kind: "appended-unconfirmed";
      readonly path: string;
      readonly detail: string;
    }
  | { readonly kind: "failed"; readonly detail: string };

type ListedRecord<T> = { readonly name: string; readonly record: T };

type RefusedRecord = {
  readonly name: string;
  readonly problem: RecordProblem | "oversized";
  readonly field?: string;
};

type RecordListing<T> =
  | { readonly kind: "missing"; readonly folder: string }
  | {
      readonly kind: "listed";
      readonly folder: string;
      readonly records: readonly ListedRecord<T>[];
      readonly refused: readonly RefusedRecord[];
      readonly temps: number;
    };

type RecordLog<T> = {
  readonly append: (record: T, name: string) => AppendResult;
  readonly list: () => RecordListing<T>;
};

type RecordLogOptions<T> = {
  readonly root: string;
  readonly format: (record: T) => string;
  readonly parse: (text: string) => ParsedRecord<T>;
  readonly maxBytes: number;
  readonly files: RecordFiles;
};

const recordSuffix = ".json";
const tempSuffix = ".tmp";
const folderMode = 0o700;
const fileMode = 0o600;

export function errorCode(error: unknown): string {
  const code: unknown =
    typeof error === "object" && error !== null
      ? Reflect.get(error, "code")
      : undefined;
  return typeof code === "string" ? code : String(error);
}

function readAtMost(descriptor: number, limit: number): Buffer {
  const buffer = Buffer.alloc(limit);
  let filled = 0;
  while (filled < limit) {
    const read = readSync(descriptor, buffer, filled, limit - filled, null);
    if (read === 0) break;
    filled += read;
  }
  return buffer.subarray(0, filled);
}

type WriteChunk = (
  descriptor: number,
  bytes: Uint8Array,
  offset: number,
  length: number,
) => number;

function writeAll(
  descriptor: number,
  bytes: Uint8Array,
  writeChunk: WriteChunk,
): void {
  let written = 0;
  while (written < bytes.length) {
    const count = writeChunk(
      descriptor,
      bytes,
      written,
      bytes.length - written,
    );
    if (count <= 0) {
      throw new Error("Short write made no progress.");
    }
    written += count;
  }
}

type SyncFolder = (folder: string) => void;

function syncDirectory(folder: string): void {
  const descriptor = openSync(folder, "r");
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function createdAncestors(
  folder: string,
  firstCreated: string | undefined,
): readonly string[] {
  if (firstCreated === undefined) return [];
  const stop = dirname(resolve(firstCreated));
  const ancestors: string[] = [];
  let current = resolve(folder);
  while (current !== stop) {
    const parent = dirname(current);
    if (parent === current) break;
    ancestors.push(parent);
    current = parent;
  }
  return ancestors;
}

export function createRecordFiles(
  writeChunk: WriteChunk = writeSync,
  syncFolder: SyncFolder = syncDirectory,
): RecordFiles {
  return {
    makeFolder: (folder, options) => {
      const firstCreated = mkdirSync(folder, {
        recursive: true,
        mode: folderMode,
      });
      if (
        firstCreated !== undefined ||
        options?.existingMode !== "preserve-existing"
      ) {
        chmodSync(folder, folderMode);
      }
      return createdAncestors(folder, firstCreated);
    },
    writeNew: (path, text) => {
      const descriptor = openSync(path, "wx", fileMode);
      try {
        writeAll(descriptor, Buffer.from(text, "utf8"), writeChunk);
        fsyncSync(descriptor);
      } finally {
        closeSync(descriptor);
      }
    },
    rename: (from, to) => {
      renameSync(from, to);
    },
    syncFolder,
    names: (folder) => {
      try {
        return readdirSync(folder);
      } catch (error) {
        if (errorCode(error) === "ENOENT") return null;
        throw error;
      }
    },
    readCapped: (path, maxBytes) => {
      const descriptor = openSync(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const stats = fstatSync(descriptor);
        if (!stats.isFile()) {
          throw new Error("Path is not a regular file.");
        }
        if (stats.size > maxBytes) return { kind: "oversized" };
        const bytes = readAtMost(descriptor, maxBytes + 1);
        return bytes.length > maxBytes
          ? { kind: "oversized" }
          : { kind: "text", text: bytes.toString("utf8") };
      } finally {
        closeSync(descriptor);
      }
    },
  };
}

export const nodeRecordFiles: RecordFiles = createRecordFiles();

type Reading<T> =
  | { readonly kind: "read"; readonly item: ListedRecord<T> }
  | { readonly kind: "refused"; readonly item: RefusedRecord };

function readOne<T>(options: RecordLogOptions<T>, name: string): Reading<T> {
  let read: CappedRead;
  try {
    read = options.files.readCapped(join(options.root, name), options.maxBytes);
  } catch {
    return { kind: "refused", item: { name, problem: "unparseable" } };
  }
  if (read.kind === "oversized")
    return { kind: "refused", item: { name, problem: "oversized" } };
  const parsed = options.parse(read.text);
  if (parsed.ok) return { kind: "read", item: { name, record: parsed.value } };
  return {
    kind: "refused",
    item:
      parsed.field === undefined
        ? { name, problem: parsed.problem }
        : { name, problem: parsed.problem, field: parsed.field },
  };
}

export function recordPath(root: string, name: string): string {
  return join(root, `${name}${recordSuffix}`);
}

export function recordLog<T>(options: RecordLogOptions<T>): RecordLog<T> {
  const { root, files } = options;
  return {
    append: (record, name) => {
      const final = recordPath(root, name);
      const temp = join(root, `.${name}${recordSuffix}${tempSuffix}`);
      let ancestors: readonly string[];
      try {
        ancestors = files.makeFolder(root);
        files.writeNew(temp, options.format(record));
        files.rename(temp, final);
      } catch (error) {
        return { kind: "failed", detail: errorCode(error) };
      }
      try {
        files.syncFolder(root);
        for (const ancestor of ancestors) files.syncFolder(ancestor);
      } catch (error) {
        return {
          kind: "appended-unconfirmed",
          path: final,
          detail: errorCode(error),
        };
      }
      return { kind: "appended", path: final };
    },
    list: () => {
      const names = files.names(root);
      if (names === null) return { kind: "missing", folder: root };
      const read = names
        .filter((name) => name.endsWith(recordSuffix) && !name.startsWith("."))
        .toSorted()
        .map((name) => readOne(options, name));
      return {
        kind: "listed",
        folder: root,
        records: read.flatMap((one) => (one.kind === "read" ? [one.item] : [])),
        refused: read.flatMap((one) =>
          one.kind === "refused" ? [one.item] : [],
        ),
        temps: names.filter((name) => name.endsWith(tempSuffix)).length,
      };
    },
  };
}
