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
const SHUTDOWN_MILLISECONDS = 1_000;

export type PathBoundary = ReturnType<typeof contractFor>["boundary"];

export type ReadHistoryDeadlines = {
  readonly atuin: number;
};

type ReadHistoryDeps = {
  readonly programs: ProgramsCapability;
  readonly boundary: PathBoundary;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly execArgv: readonly string[];
  readonly deadlines: ReadHistoryDeadlines;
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

type TerminationCheck =
  | { readonly failed: true; readonly outcome: ReadHistoryOutcome }
  | { readonly failed: false; readonly exitCode: number };

function classifyTerminationFailure(
  result: ProgramResult,
  details: ProgramDetails | undefined,
): TerminationCheck {
  if (details?.timedOut === true) {
    return { failed: true, outcome: { ok: false, kind: "timeout" } };
  }
  if (result.exitCode === null) {
    const signalName =
      details?.signal !== undefined && details.signal !== null
        ? String(details.signal)
        : null;
    return {
      failed: true,
      outcome: { ok: false, kind: "signal", signal: signalName },
    };
  }
  if (!result.terminationConfirmed) {
    return { failed: true, outcome: { ok: false, kind: "unconfirmed" } };
  }
  if (
    details !== undefined &&
    (details.stdoutTruncated || details.stderrTruncated)
  ) {
    return { failed: true, outcome: { ok: false, kind: "output-truncated" } };
  }
  return { failed: false, exitCode: result.exitCode };
}

function classifyAtuinResult(
  result: ProgramResult,
  details: ProgramDetails | undefined,
): ReadHistoryOutcome {
  const termination = classifyTerminationFailure(result, details);
  if (termination.failed) {
    return termination.outcome;
  }
  if (
    termination.exitCode === 1 &&
    result.stdout.length === 0 &&
    result.stderr.length === 0
  ) {
    return { ok: true, entries: [] };
  }
  if (termination.exitCode !== 0) {
    return {
      ok: false,
      kind: "search-failed",
      exitCode: termination.exitCode,
    };
  }
  const parsed = parseNdjsonEntries(result.stdout, {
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
  if (atuinPath === null || atuinPath.includes("=")) {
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

  const sessionId = resolveSessionId(deps.env.ATUIN_SESSION);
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
    timeoutMilliseconds: deps.deadlines.atuin,
    shutdownMilliseconds: SHUTDOWN_MILLISECONDS,
    outputLimitBytes: OUTPUT_LIMIT_BYTES,
  });

  return classifyAtuinResult(result, programDetails(result));
}
