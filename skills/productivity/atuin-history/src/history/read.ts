import type {
  ParsedPath,
  ProgramResult,
  ProgramsCapability,
  contractFor,
} from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import type { ProgramDetails } from "agent-cli-kernel/addons/programs";
import {
  buildRecentArgv,
  parseNdjsonEntries,
  resolveSessionId,
} from "./rules.ts";
import type { HistoryEntry, RecentRequest } from "./rules.ts";

const OUTPUT_LIMIT_BYTES = 1_048_576;

export type PathBoundary = ReturnType<typeof contractFor>["boundary"];

export type ReadHistoryDeadlines = {
  readonly atuinMilliseconds: number;
  readonly shutdownMilliseconds: number;
};

type ReadHistoryDeps = {
  readonly programs: ProgramsCapability;
  readonly boundary: PathBoundary;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly execArgv: readonly string[];
  readonly deadlines: ReadHistoryDeadlines;
  readonly generateUuid: () => string;
};

export type ReadHistoryOutcome =
  | { readonly ok: true; readonly entries: readonly HistoryEntry[] }
  | { readonly ok: false; readonly kind: "no-env-file-required" }
  | { readonly ok: false; readonly kind: "atuin-not-found" }
  | { readonly ok: false; readonly kind: "env-not-found" }
  | { readonly ok: false; readonly kind: "timeout" }
  | {
      readonly ok: false;
      readonly kind: "signal";
      readonly signal: string | null;
    }
  | { readonly ok: false; readonly kind: "unconfirmed" }
  | { readonly ok: false; readonly kind: "output-truncated" }
  | {
      readonly ok: false;
      readonly kind: "search-failed";
      readonly exitCode: number;
    }
  | { readonly ok: false; readonly kind: "malformed-output" };

function resolveBoundaryExecutable(
  name: string,
  pathEnv: string | undefined,
  boundary: PathBoundary,
  fallbackToDefaultPath: boolean,
): ParsedPath | null {
  const located =
    Bun.which(name, { PATH: pathEnv ?? "" }) ??
    (fallbackToDefaultPath ? Bun.which(name) : null);
  if (located === null) {
    return null;
  }
  try {
    return boundary.path(located);
  } catch {
    return null;
  }
}

function classifyTerminationFailure(
  result: ProgramResult,
  details: ProgramDetails | undefined,
): ReadHistoryOutcome | null {
  if (details?.timedOut === true) {
    return { ok: false, kind: "timeout" };
  }
  if (result.exitCode === null) {
    const signalName =
      details?.signal !== undefined && details.signal !== null
        ? String(details.signal)
        : null;
    return { ok: false, kind: "signal", signal: signalName };
  }
  if (!result.terminationConfirmed) {
    return { ok: false, kind: "unconfirmed" };
  }
  if (
    details !== undefined &&
    (details.stdoutTruncated || details.stderrTruncated)
  ) {
    return { ok: false, kind: "output-truncated" };
  }
  return null;
}

function classifyAtuinResult(
  result: ProgramResult,
  details: ProgramDetails | undefined,
  currentCwd: string,
): ReadHistoryOutcome {
  const terminationFailure = classifyTerminationFailure(result, details);
  if (terminationFailure !== null) {
    return terminationFailure;
  }
  if (
    result.exitCode === 1 &&
    result.stdout.length === 0 &&
    result.stderr.length === 0
  ) {
    return { ok: true, entries: [] };
  }
  if (result.exitCode !== 0) {
    return {
      ok: false,
      kind: "search-failed",
      exitCode: result.exitCode ?? 1,
    };
  }
  const parsed = parseNdjsonEntries(result.stdout, {
    currentCwd,
    workspaceRoot: null,
    requestedAuthor: "user",
  });
  if (!parsed.ok) {
    return { ok: false, kind: "malformed-output" };
  }
  return { ok: true, entries: parsed.entries };
}

export async function readHistory(
  request: RecentRequest,
  deps: ReadHistoryDeps,
): Promise<ReadHistoryOutcome> {
  if (!deps.execArgv.includes("--no-env-file")) {
    return { ok: false, kind: "no-env-file-required" };
  }

  const atuinPath = Bun.which("atuin", { PATH: deps.env.PATH ?? "" });
  if (atuinPath === null) {
    return { ok: false, kind: "atuin-not-found" };
  }

  const envExecutable = resolveBoundaryExecutable(
    "env",
    deps.env.PATH,
    deps.boundary,
    true,
  );
  if (envExecutable === null) {
    return { ok: false, kind: "env-not-found" };
  }

  const sessionId = resolveSessionId(deps.env.ATUIN_SESSION, deps.generateUuid);
  const searchArgv = buildRecentArgv(request);

  const result = await deps.programs.inspect({
    executable: envExecutable,
    args: [
      "-u",
      "ATUIN_QUERY",
      `ATUIN_SESSION=${sessionId}`,
      atuinPath,
      ...searchArgv,
    ],
    timeoutMilliseconds: deps.deadlines.atuinMilliseconds,
    shutdownMilliseconds: deps.deadlines.shutdownMilliseconds,
    outputLimitBytes: OUTPUT_LIMIT_BYTES,
  });

  return classifyAtuinResult(result, programDetails(result), deps.cwd);
}
