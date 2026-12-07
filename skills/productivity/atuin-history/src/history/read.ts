import type {
  ParsedPath,
  ProgramsCapability,
  contractFor,
} from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import {
  buildHistoryArgv,
  classifyAtuinOutput,
  resolveSession,
} from "./rules.ts";
import type {
  AtuinClassificationOutcome,
  HistoryReadRequest,
} from "./rules.ts";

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
  | AtuinClassificationOutcome
  | { readonly ok: false; readonly kind: "no-env-file-required" }
  | { readonly ok: false; readonly kind: "session-required" }
  | { readonly ok: false; readonly kind: "atuin-not-found" }
  | { readonly ok: false; readonly kind: "env-not-found" };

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

export async function readHistory(
  request: HistoryReadRequest,
  deps: ReadHistoryDeps,
): Promise<ReadHistoryOutcome> {
  if (!deps.execArgv.includes("--no-env-file")) {
    return { ok: false, kind: "no-env-file-required" };
  }

  const session = resolveSession(
    deps.env.ATUIN_SESSION,
    request.scope ?? "global",
  );
  if (!session.ok) {
    return session;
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

  const searchArgv = buildHistoryArgv(request);

  const result = await deps.programs.inspect({
    executable: envExecutable,
    args: [
      "-u",
      "ATUIN_QUERY",
      `ATUIN_SESSION=${session.sessionId}`,
      atuinPath,
      ...searchArgv,
    ],
    timeoutMilliseconds: deps.deadlines.atuin,
    shutdownMilliseconds: SHUTDOWN_MILLISECONDS,
    outputLimitBytes: OUTPUT_LIMIT_BYTES,
  });

  const details = programDetails(result);
  const signalName =
    details?.signal !== undefined && details.signal !== null
      ? String(details.signal)
      : null;

  return classifyAtuinOutput(
    {
      exitCode: result.exitCode,
      terminationConfirmed: result.terminationConfirmed,
      stdout: result.stdout,
      stderr: result.stderr,
      timedOut: details?.timedOut === true,
      signal: signalName,
      stdoutTruncated: details?.stdoutTruncated === true,
      stderrTruncated: details?.stderrTruncated === true,
    },
    { requestedAuthor: "user" },
  );
}
