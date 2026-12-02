import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";

const FALLOW_CACHE_WARN_BYTES = 512 * 1024 * 1024;

const SHELL_SAFE_WORD = /^[\w@%+=:,./-]+$/;

type FallowCacheSize = {
  readonly folder: string;
  readonly bytes: number;
  readonly warning: string | null;
};

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");

function folderBytes(path: string): number {
  let entries;
  try {
    entries = readdirSync(path, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of entries) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) total += folderBytes(child);
    else if (entry.isFile()) total += fileBytesUnlessVanished(child);
  }
  return total;
}

function fileBytesUnlessVanished(path: string): number {
  try {
    return lstatSync(path).size;
  } catch (error) {
    const code: unknown =
      error instanceof Error && Object.hasOwn(error, "code")
        ? Reflect.get(error, "code")
        : undefined;
    if (code === "ENOENT") return 0;
    throw error;
  }
}

function shellWord(word: string): string {
  return SHELL_SAFE_WORD.test(word)
    ? word
    : `'${word.replaceAll("'", "'\\''")}'`;
}

function pruneCommand(root: string): string {
  return `bunx fallow audit-cache prune --root ${shellWord(root)}`;
}

function megabytes(bytes: number): string {
  return `${String(Math.round(bytes / (1024 * 1024)))} MB`;
}

export function inspectFallowCache(root: string | undefined): FallowCacheSize {
  const inspectedRoot = root ?? repositoryRoot;
  const folder = join(inspectedRoot, ".fallow");
  const bytes = folderBytes(folder);
  return {
    folder,
    bytes,
    warning:
      bytes > FALLOW_CACHE_WARN_BYTES
        ? `[fallow-cache] ${folder} holds ${megabytes(bytes)}, above ${megabytes(FALLOW_CACHE_WARN_BYTES)}. Repair: ${pruneCommand(inspectedRoot)}`
        : null,
  };
}
