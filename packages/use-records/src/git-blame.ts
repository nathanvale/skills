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
    if (older.ok) newest = candidate;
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
    if (!blamed.ok) continue;
    for (const item of parseBlamePorcelain(blamed.stdout)) {
      if (!found.has(item.value)) found.set(item.value, item);
    }
  }
  return newestFirstParent([...found.values()], git);
}

function addTargetRange(
  byFile: Map<string, BlameRange[]>,
  file: string,
  range: BlameRange,
): void {
  const existing = byFile.get(file);
  if (existing === undefined) byFile.set(file, [range]);
  else existing.push(range);
}

type HunkHeader = {
  readonly oldStart: number;
  readonly oldCount: number;
  readonly newStart: number;
};

function parseHunkHeader(line: string): HunkHeader | null {
  const match = hunkPattern.exec(line);
  if (match === null) return null;
  return {
    oldStart: Number(match[1]),
    oldCount: match[2] === undefined ? 1 : Number(match[2]),
    newStart: Number(match[3]),
  };
}

type DiffState = {
  oldFile: string | null;
  newFile: string | null;
  firstFile: SourceFile | "unknown";
  firstLine: LineNumber | "unknown";
  capturedFirst: boolean;
  readonly byFile: Map<string, BlameRange[]>;
};

function captureFirstLocation(state: DiffState, hunk: HunkHeader): void {
  if (state.capturedFirst) return;
  const candidatePath = state.newFile ?? state.oldFile;
  if (candidatePath === null) return;
  const candidateLine =
    state.newFile === null
      ? Math.max(1, hunk.oldStart)
      : Math.max(1, hunk.newStart);
  const parsedFile = sourceFile(candidatePath);
  const parsedLine = lineNumber(candidateLine);
  if (!parsedFile.ok || !parsedLine.ok) return;
  state.firstFile = parsedFile.value;
  state.firstLine = parsedLine.value;
  state.capturedFirst = true;
}

function processDiffLine(state: DiffState, rawLine: string): void {
  const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
  if (line.startsWith("diff --git ")) {
    state.oldFile = null;
    state.newFile = null;
    return;
  }
  if (line.startsWith("--- ")) {
    state.oldFile = line.startsWith("--- a/") ? line.slice(6) : null;
    return;
  }
  if (line.startsWith("+++ ")) {
    state.newFile = line.startsWith("+++ b/") ? line.slice(6) : null;
    return;
  }
  const hunk = parseHunkHeader(line);
  if (hunk === null) return;
  captureFirstLocation(state, hunk);
  if (state.oldFile !== null && hunk.oldCount > 0 && hunk.oldStart >= 1) {
    addTargetRange(state.byFile, state.oldFile, [
      hunk.oldStart,
      hunk.oldStart + hunk.oldCount - 1,
    ]);
  }
}

export function parseFixDiff(stdout: string): ParsedFixDiff {
  const state: DiffState = {
    oldFile: null,
    newFile: null,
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
