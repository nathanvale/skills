import { lstat, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type {
  ParsedPath,
  ProgramsCapability,
  contractFor,
} from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import { resolveRealPathWithAncestors } from "../doctor/paths.ts";
import {
  buildHistoryArgv,
  classifyAtuinOutput,
  resolveSession,
} from "./rules.ts";
import type {
  AtuinClassificationOutcome,
  HistoryReadRequest,
  LocationContext,
} from "./rules.ts";

const OUTPUT_LIMIT_BYTES = 1_048_576;
const SHUTDOWN_MILLISECONDS = 1_000;
const WORKSPACE_MARKERS = [".git", ".jj"] as const;

export type PathBoundary = ReturnType<typeof contractFor>["boundary"];

export type ReadHistoryDeadlines = {
  readonly atuin: number;
};

type ReadHistoryDeps = {
  readonly programs: Pick<ProgramsCapability, "inspect">;
  readonly boundary: PathBoundary;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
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

async function tryRealpath(targetPath: string): Promise<string | null> {
  try {
    return await realpath(targetPath);
  } catch {
    return null;
  }
}

async function hasWorkspaceMarker(dirPath: string): Promise<boolean> {
  for (const marker of WORKSPACE_MARKERS) {
    try {
      await lstat(join(dirPath, marker));
      return true;
    } catch {
      continue;
    }
  }
  return false;
}

async function findNearestWorkspaceRoot(
  startDir: string,
): Promise<string | null> {
  let current = startDir;
  while (true) {
    if (await hasWorkspaceMarker(current)) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

function addUniquePath(list: string[], candidate: string | null): void {
  if (candidate !== null && candidate.length > 0 && !list.includes(candidate)) {
    list.push(candidate);
  }
}

async function resolveLocationContext(options: {
  readonly cwd: string;
  readonly envPwd: string | undefined;
}): Promise<LocationContext> {
  if (options.cwd.length === 0) {
    return { cwdSpellings: [], workspaceRootSpellings: [] };
  }
  const givenCwd = resolve(options.cwd);
  const realCwd = await tryRealpath(givenCwd);
  const cwdSpellings: string[] = [];
  addUniquePath(cwdSpellings, givenCwd);
  addUniquePath(cwdSpellings, realCwd);

  let verifiedPwd: string | null = null;
  if (
    options.envPwd !== undefined &&
    options.envPwd.length > 0 &&
    isAbsolute(options.envPwd) &&
    realCwd !== null
  ) {
    const candidatePwd = resolve(options.envPwd);
    const realPwd = await tryRealpath(candidatePwd);
    if (realPwd === realCwd) {
      verifiedPwd = candidatePwd;
      addUniquePath(cwdSpellings, candidatePwd);
    }
  }

  const workspaceRootSpellings: string[] = [];
  const givenRoot = await findNearestWorkspaceRoot(givenCwd);
  if (givenRoot !== null) {
    addUniquePath(workspaceRootSpellings, givenRoot);
    addUniquePath(workspaceRootSpellings, await tryRealpath(givenRoot));
  }
  if (realCwd !== null && realCwd !== givenCwd) {
    const realRoot = await findNearestWorkspaceRoot(realCwd);
    if (realRoot !== null) {
      addUniquePath(workspaceRootSpellings, realRoot);
    }
  }

  if (verifiedPwd !== null && verifiedPwd !== givenCwd) {
    const pwdRoot = await findNearestWorkspaceRoot(verifiedPwd);
    if (pwdRoot !== null) {
      addUniquePath(workspaceRootSpellings, pwdRoot);
    }
  }

  return { cwdSpellings, workspaceRootSpellings };
}

function extractUniqueAbsoluteCwds(stdout: string): readonly string[] {
  if (stdout.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  for (const line of stdout.split("\n")) {
    if (line.length === 0) {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed) ||
      !Object.hasOwn(parsed, "cwd")
    ) {
      continue;
    }
    const rawCwd: unknown = Reflect.get(parsed, "cwd");
    if (typeof rawCwd === "string" && rawCwd.length > 0 && isAbsolute(rawCwd)) {
      seen.add(rawCwd);
    }
  }
  return [...seen];
}

async function resolveEntryRealPaths(
  stdout: string,
  cwd: string,
): Promise<ReadonlyMap<string, string>> {
  const uniqueCwds = extractUniqueAbsoluteCwds(stdout);
  const resolvedPaths = new Map<string, string>();
  for (const entryCwd of uniqueCwds) {
    const resolved = await resolveRealPathWithAncestors(entryCwd, cwd);
    resolvedPaths.set(entryCwd, resolved);
  }
  return resolvedPaths;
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

  const locationContext = await resolveLocationContext({
    cwd: deps.cwd,
    envPwd: deps.env.PWD,
  });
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
  const timedOut = details?.timedOut === true;
  const outputTruncated =
    result.outputTruncated ||
    details?.stdoutTruncated === true ||
    details?.stderrTruncated === true;
  const entryRealPaths =
    result.exitCode === 0 && !timedOut && !outputTruncated
      ? await resolveEntryRealPaths(result.stdout, deps.cwd)
      : undefined;

  return classifyAtuinOutput({
    exitCode: result.exitCode,
    terminationConfirmed: result.terminationConfirmed,
    stdout: result.stdout,
    stderr: result.stderr,
    timedOut,
    signal: signalName,
    outputTruncated,
    locationContext:
      entryRealPaths !== undefined
        ? { ...locationContext, entryRealPaths }
        : locationContext,
  });
}
