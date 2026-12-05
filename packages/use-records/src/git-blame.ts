import type { GitRunner } from "./git-commits.ts";
import type {
  LineNumber,
  Sha,
  SourceFile,
  StampedCommit,
} from "./use-record.ts";
import { lineNumber, sha, sourceFile } from "./use-record.ts";

type BlameRange = readonly [number, number];

type BlameTarget = {
  readonly file: string;
  readonly ranges: readonly BlameRange[];
};

type ParsedFixDiff = {
  readonly file: SourceFile | "unknown";
  readonly line: LineNumber | "unknown";
  readonly targets: readonly BlameTarget[];
};

const hunkPattern = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const porcelainShaPattern = /^([0-9a-f]{40}) \d+ \d+/;
const zeroSha = "0".repeat(40);

function parseBlamePorcelain(stdout: string): readonly Sha[] {
  const found = new Map<string, Sha>();
  for (const line of stdout.split("\n")) {
    const match = porcelainShaPattern.exec(line);
    const hex = match?.[1];
    if (hex === undefined || hex === zeroSha || found.has(hex)) continue;
    const parsed = sha(hex);
    if (parsed.ok) found.set(hex, parsed.value);
  }
  return [...found.values()];
}

async function newestFirstParent(
  commits: readonly Sha[],
  git: GitRunner,
): Promise<StampedCommit> {
  const [first, ...rest] = commits;
  if (first === undefined) return "unknown";
  let newest = first;
  for (const candidate of rest) {
    const older = await git([
      "merge-base",
      "--is-ancestor",
      newest.value,
      candidate.value,
    ]);
    if (older.ok) {
      newest = candidate;
      continue;
    }
    if (older.kind === "exit" && older.exitCode === 1) continue;
    return "unknown";
  }
  return newest;
}

export async function blameLinesAt(
  commit: Sha,
  targets: readonly BlameTarget[],
  git: GitRunner,
): Promise<StampedCommit> {
  const found = new Map<string, Sha>();
  for (const target of targets) {
    if (target.ranges.length === 0) continue;
    const lineArgs = target.ranges.flatMap(([start, end]) => [
      "-L",
      `${String(start)},${String(end)}`,
    ]);
    const blamed = await git([
      "blame",
      "--first-parent",
      "--line-porcelain",
      ...lineArgs,
      commit.value,
      "--",
      target.file,
    ]);
    if (!blamed.ok) return "unknown";
    for (const item of parseBlamePorcelain(blamed.stdout)) {
      if (!found.has(item.value)) found.set(item.value, item);
    }
  }
  return newestFirstParent([...found.values()], git);
}

function addRemovedLine(
  byFile: Map<string, BlameRange[]>,
  file: string,
  line: number,
): void {
  if (line < 1) return;
  const existing = byFile.get(file);
  if (existing === undefined) {
    byFile.set(file, [[line, line]]);
    return;
  }
  const last = existing.at(-1);
  if (last !== undefined && last[1] + 1 === line) {
    existing[existing.length - 1] = [last[0], line];
    return;
  }
  existing.push([line, line]);
}

type HunkHeader = {
  readonly oldStart: number;
  readonly oldCount: number;
  readonly newStart: number;
  readonly newCount: number;
};

type HeaderPath =
  | { readonly kind: "path"; readonly value: string }
  | { readonly kind: "none" }
  | { readonly kind: "invalid" };

const singleCharEscapes: Readonly<Record<string, number>> = {
  '"': 0x22,
  "\\": 0x5c,
  a: 0x07,
  b: 0x08,
  f: 0x0c,
  n: 0x0a,
  r: 0x0d,
  t: 0x09,
  v: 0x0b,
};

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

function parseOctalByte(raw: string, start: number): number | null {
  const digits = raw.slice(start, start + 3);
  if (!/^[0-7]{3}$/.test(digits)) return null;
  const byte = Number.parseInt(digits, 8);
  return byte <= 0xff ? byte : null;
}

function appendUtf8Bytes(bytes: number[], text: string): void {
  if (text.length === 0) return;
  for (const byte of utf8Encoder.encode(text)) bytes.push(byte);
}

function decodeGitEscape(
  inner: string,
  slash: number,
): { readonly byte: number; readonly nextIndex: number } | null {
  const next = inner[slash + 1];
  if (next === undefined) return null;
  const mapped = singleCharEscapes[next];
  if (mapped !== undefined) return { byte: mapped, nextIndex: slash + 2 };
  const octal = parseOctalByte(inner, slash + 1);
  return octal === null ? null : { byte: octal, nextIndex: slash + 4 };
}

function unquoteGitPath(raw: string): string | null {
  if (raw.length < 2 || !raw.startsWith('"') || !raw.endsWith('"')) return null;
  const inner = raw.slice(1, -1);
  const bytes: number[] = [];
  let index = 0;
  while (index < inner.length) {
    const slash = inner.indexOf("\\", index);
    if (slash === -1) {
      appendUtf8Bytes(bytes, inner.slice(index));
      break;
    }
    appendUtf8Bytes(bytes, inner.slice(index, slash));
    const escaped = decodeGitEscape(inner, slash);
    if (escaped === null) return null;
    bytes.push(escaped.byte);
    index = escaped.nextIndex;
  }
  try {
    return utf8Decoder.decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}

function parseHeaderPath(rawPath: string, prefix: "a/" | "b/"): HeaderPath {
  const trimmed = rawPath.endsWith("\t") ? rawPath.slice(0, -1) : rawPath;
  if (trimmed === "/dev/null") return { kind: "none" };
  const decoded = trimmed.startsWith('"') ? unquoteGitPath(trimmed) : trimmed;
  if (decoded === null || !decoded.startsWith(prefix))
    return { kind: "invalid" };
  return { kind: "path", value: decoded.slice(prefix.length) };
}

function parseHunkHeader(line: string): HunkHeader | null {
  const match = hunkPattern.exec(line);
  if (match === null) return null;
  return {
    oldStart: Number(match[1]),
    oldCount: match[2] === undefined ? 1 : Number(match[2]),
    newStart: Number(match[3]),
    newCount: match[4] === undefined ? 1 : Number(match[4]),
  };
}

type DiffState = {
  oldFile: HeaderPath;
  newFile: HeaderPath;
  currentOldLine: number;
  remainingOld: number;
  remainingNew: number;
  firstFile: SourceFile | "unknown";
  firstLine: LineNumber | "unknown";
  capturedFirst: boolean;
  readonly byFile: Map<string, BlameRange[]>;
};

function captureFirstLocation(state: DiffState, hunk: HunkHeader): void {
  if (state.capturedFirst) return;
  state.capturedFirst = true;
  if (state.newFile.kind === "invalid" || state.oldFile.kind === "invalid")
    return;
  const candidatePath =
    state.newFile.kind === "path"
      ? state.newFile.value
      : state.oldFile.kind === "path"
        ? state.oldFile.value
        : null;
  if (candidatePath === null) return;
  const candidateLine =
    state.newFile.kind === "none"
      ? Math.max(1, hunk.oldStart)
      : Math.max(1, hunk.newStart);
  const parsedFile = sourceFile(candidatePath);
  const parsedLine = lineNumber(candidateLine);
  if (!parsedFile.ok || !parsedLine.ok) return;
  state.firstFile = parsedFile.value;
  state.firstLine = parsedLine.value;
}

function consumeHunkLine(state: DiffState, line: string): void {
  if (line.startsWith("-")) {
    if (state.remainingOld > 0) {
      if (state.oldFile.kind === "path")
        addRemovedLine(state.byFile, state.oldFile.value, state.currentOldLine);
      state.currentOldLine += 1;
      state.remainingOld -= 1;
    }
    return;
  }
  if (line.startsWith("+")) {
    if (state.remainingNew > 0) state.remainingNew -= 1;
    return;
  }
  if (line.startsWith(" ")) {
    if (state.remainingOld > 0) {
      state.currentOldLine += 1;
      state.remainingOld -= 1;
    }
    if (state.remainingNew > 0) state.remainingNew -= 1;
  }
}

function processDiffLine(state: DiffState, rawLine: string): void {
  const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
  if (state.remainingOld > 0 || state.remainingNew > 0) {
    consumeHunkLine(state, line);
    return;
  }
  if (line.startsWith("diff --git ")) {
    state.oldFile = { kind: "none" };
    state.newFile = { kind: "none" };
    return;
  }
  if (line.startsWith("--- ")) {
    state.oldFile = parseHeaderPath(line.slice(4), "a/");
    return;
  }
  if (line.startsWith("+++ ")) {
    state.newFile = parseHeaderPath(line.slice(4), "b/");
    return;
  }
  const hunk = parseHunkHeader(line);
  if (hunk === null) return;
  state.currentOldLine = hunk.oldStart;
  state.remainingOld = hunk.oldCount;
  state.remainingNew = hunk.newCount;
  captureFirstLocation(state, hunk);
}

export function parseFixDiff(stdout: string): ParsedFixDiff {
  const state: DiffState = {
    oldFile: { kind: "none" },
    newFile: { kind: "none" },
    currentOldLine: 0,
    remainingOld: 0,
    remainingNew: 0,
    firstFile: "unknown",
    firstLine: "unknown",
    capturedFirst: false,
    byFile: new Map<string, BlameRange[]>(),
  };
  for (const rawLine of stdout.split("\n")) processDiffLine(state, rawLine);
  return {
    file: state.firstFile,
    line: state.firstLine,
    targets: [...state.byFile.entries()].map(([file, ranges]) => ({
      file,
      ranges,
    })),
  };
}
