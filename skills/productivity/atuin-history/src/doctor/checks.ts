import { open, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import type { PathBoundary } from "../history/read.ts";
import { readHistory } from "../history/read.ts";
import type { DoctorFinding } from "./finding.ts";
import type { ResolvedDoctorPaths } from "./paths.ts";
import { resolveRealPathWithAncestors } from "./paths.ts";
import type { SemverVersion, SupportedShell } from "./rules.ts";
import {
  buildAgentReadFailureFinding,
  buildFiltersFinding,
  buildVersionComparisonFinding,
  displayPath,
  hasActiveShellHook,
  isDatabaseFresh,
  nonEmptyEnv,
  parseAtuinInfoDbPath,
  parseSearchFiltersOutput,
  parseStrictSemver,
  parseSupportedShell,
  shellHookInstallLine,
} from "./rules.ts";

const OUTPUT_LIMIT_BYTES = 1_048_576;
const SHUTDOWN_MILLISECONDS = 1_000;
const LATEST_RELEASE_MAX_BYTES = 262_144;
const RC_FILE_MAX_BYTES = 262_144;

type DoctorCheckDeps = {
  readonly programs: Pick<ProgramsCapability, "inspect">;
  readonly boundary: PathBoundary;
  readonly signal: AbortSignal;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly execArgv: readonly string[];
  readonly now: () => Date;
  readonly latestReleaseUrl: string;
  readonly deadlines: {
    readonly atuin: number;
    readonly lookup: number;
  };
};

type LoadedPinForVersion =
  | { readonly ok: true; readonly version: SemverVersion }
  | { readonly ok: false };

async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<string | null> {
  const lengthHeader = response.headers.get("content-length");
  if (lengthHeader !== null) {
    const declared = Number.parseInt(lengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
  }
  if (response.body === null) {
    return "";
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let completed = false;
  try {
    while (true) {
      if (signal.aborted) {
        return null;
      }
      const next = await reader.read();
      if (next.done) {
        completed = true;
        break;
      }
      totalBytes += next.value.byteLength;
      if (totalBytes > maxBytes) {
        return null;
      }
      chunks.push(next.value);
    }
  } finally {
    if (!completed) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

const LATEST_UNKNOWN_FINDING: DoctorFinding = {
  check: "version",
  status: "warn",
  cause: "latest-unknown",
  repair:
    "Check network connectivity or retry later to verify the latest Atuin release.",
};

export async function checkVersion(
  loadedPin: LoadedPinForVersion,
  deps: DoctorCheckDeps,
  resolvedPaths: ResolvedDoctorPaths,
): Promise<DoctorFinding> {
  if (!loadedPin.ok) {
    return {
      check: "version",
      status: "skipped",
      cause: "pin-failed",
    };
  }

  const signal = AbortSignal.any([
    deps.signal,
    AbortSignal.timeout(deps.deadlines.lookup),
  ]);

  let response: Response;
  try {
    response = await fetch(deps.latestReleaseUrl, {
      signal,
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "atuin-history-doctor",
      },
    });
  } catch {
    return LATEST_UNKNOWN_FINDING;
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return LATEST_UNKNOWN_FINDING;
  }

  let bodyText: string | null;
  try {
    bodyText = await readBoundedResponseText(
      response,
      LATEST_RELEASE_MAX_BYTES,
      signal,
    );
  } catch {
    return LATEST_UNKNOWN_FINDING;
  }
  if (bodyText === null) {
    return LATEST_UNKNOWN_FINDING;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return LATEST_UNKNOWN_FINDING;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return LATEST_UNKNOWN_FINDING;
  }
  const tagName: unknown = Reflect.get(parsed, "tag_name");
  if (typeof tagName !== "string") {
    return LATEST_UNKNOWN_FINDING;
  }
  const latestVersion = parseStrictSemver(tagName);
  if (latestVersion === null) {
    return LATEST_UNKNOWN_FINDING;
  }

  return buildVersionComparisonFinding({
    pinVersion: loadedPin.version,
    latestVersion,
    home: resolvedPaths.home,
    pinFile: resolvedPaths.pinFile,
  });
}

function shellRcCandidates(
  shell: SupportedShell,
  env: Readonly<Record<string, string | undefined>>,
  home: string | undefined,
): readonly string[] {
  switch (shell) {
    case "zsh": {
      const zdotdir = nonEmptyEnv(env.ZDOTDIR);
      if (zdotdir !== undefined) {
        return [join(zdotdir, ".zshrc")];
      }
      return home !== undefined ? [join(home, ".zshrc")] : [];
    }
    case "bash":
      return home !== undefined
        ? [join(home, ".bashrc"), join(home, ".bash_profile")]
        : [];
    case "fish":
      return home !== undefined
        ? [join(home, ".config", "fish", "config.fish")]
        : [];
    default: {
      const unhandled: never = shell;
      return unhandled;
    }
  }
}

function defaultRcLabel(shell: SupportedShell): string {
  switch (shell) {
    case "zsh":
      return "~/.zshrc";
    case "bash":
      return "~/.bashrc";
    case "fish":
      return "~/.config/fish/config.fish";
    default: {
      const unhandled: never = shell;
      return unhandled;
    }
  }
}

function isMissingFileError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const code: unknown = Reflect.get(error, "code");
  return code === "ENOENT" || code === "ENOTDIR";
}

async function readBoundedTextFile(
  filePath: string,
  maxBytes: number,
): Promise<string | null> {
  let handle;
  try {
    handle = await open(filePath, "r");
  } catch (error) {
    if (isMissingFileError(error)) {
      return null;
    }
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      return null;
    }
    const buffer = new Uint8Array(maxBytes + 1);
    let totalBytes = 0;
    while (totalBytes <= maxBytes) {
      const { bytesRead } = await handle.read(
        buffer,
        totalBytes,
        buffer.byteLength - totalBytes,
        null,
      );
      if (bytesRead === 0) {
        break;
      }
      totalBytes += bytesRead;
    }
    if (totalBytes > maxBytes) {
      return null;
    }
    return new TextDecoder().decode(buffer.subarray(0, totalBytes));
  } finally {
    await handle.close();
  }
}

export async function checkShellHook(
  deps: DoctorCheckDeps,
  resolvedPaths: ResolvedDoctorPaths,
): Promise<DoctorFinding> {
  const shell = parseSupportedShell(deps.env.SHELL);
  if (shell === null) {
    return {
      check: "shell-hook",
      status: "warn",
      cause: "shell-unknown",
      repair:
        "Set SHELL to zsh, bash, or fish and add the matching `atuin init <shell>` hook to your shell rc file.",
    };
  }

  const rawCandidates = shellRcCandidates(shell, deps.env, resolvedPaths.home);
  const resolvedCandidates = await Promise.all(
    rawCandidates.map((candidate) =>
      resolveRealPathWithAncestors(candidate, deps.cwd),
    ),
  );

  for (const rcPath of resolvedCandidates) {
    const content = await readBoundedTextFile(rcPath, RC_FILE_MAX_BYTES);
    if (content !== null && hasActiveShellHook(content)) {
      return {
        check: "shell-hook",
        status: "ok",
        cause: "shell-hook-ok",
      };
    }
  }

  const primaryPath = resolvedCandidates[0];
  const shownPath =
    primaryPath !== undefined
      ? displayPath(resolvedPaths.home, primaryPath)
      : defaultRcLabel(shell);
  return {
    check: "shell-hook",
    status: "warn",
    cause: "shell-hook-missing",
    repair: `Add \`${shellHookInstallLine(shell)}\` to ${shownPath}.`,
  };
}

const FILTERS_UNPARSEABLE_FINDING: DoctorFinding = {
  check: "filters",
  status: "warn",
  cause: "filters-unparseable",
  repair:
    "Verify Atuin config so `atuin config get --resolved search.filters` lists the configured filter modes.",
};

async function inspectAtuinStdout(
  executable: ParsedPath,
  args: readonly string[],
  deps: DoctorCheckDeps,
): Promise<string | null> {
  const result = await deps.programs.inspect({
    executable,
    args,
    timeoutMilliseconds: deps.deadlines.atuin,
    shutdownMilliseconds: SHUTDOWN_MILLISECONDS,
    outputLimitBytes: OUTPUT_LIMIT_BYTES,
  });
  const details = programDetails(result);
  if (
    details?.timedOut === true ||
    result.exitCode !== 0 ||
    !result.terminationConfirmed ||
    result.outputTruncated ||
    details?.stdoutTruncated === true ||
    details?.stderrTruncated === true
  ) {
    return null;
  }
  return result.stdout;
}

export async function checkFilters(
  executable: ParsedPath,
  deps: DoctorCheckDeps,
): Promise<DoctorFinding> {
  const stdout = await inspectAtuinStdout(
    executable,
    ["config", "get", "--resolved", "search.filters"],
    deps,
  );
  if (stdout === null) {
    return FILTERS_UNPARSEABLE_FINDING;
  }
  const parsed = parseSearchFiltersOutput(stdout);
  if (parsed === null) {
    return FILTERS_UNPARSEABLE_FINDING;
  }
  return buildFiltersFinding(parsed);
}

const INFO_UNPARSEABLE_FINDING: DoctorFinding = {
  check: "database",
  status: "warn",
  cause: "info-unparseable",
  repair: "Run `atuin info` and verify Atuin reports a valid client db path.",
};

async function statMtimeIfFile(filePath: string): Promise<number | null> {
  try {
    const info = await stat(filePath);
    return info.isFile() ? info.mtimeMs : null;
  } catch (error) {
    if (isMissingFileError(error)) {
      return null;
    }
    throw error;
  }
}

export async function checkDatabase(
  executable: ParsedPath,
  deps: DoctorCheckDeps,
  resolvedPaths: ResolvedDoctorPaths,
): Promise<DoctorFinding> {
  const stdout = await inspectAtuinStdout(executable, ["info"], deps);
  if (stdout === null) {
    return INFO_UNPARSEABLE_FINDING;
  }
  const rawDbPath = parseAtuinInfoDbPath(stdout);
  if (rawDbPath === null) {
    return INFO_UNPARSEABLE_FINDING;
  }

  const realDbPath = await resolveRealPathWithAncestors(rawDbPath, deps.cwd);
  const shownDbPath = displayPath(resolvedPaths.home, realDbPath);
  const dbMtimeMs = await statMtimeIfFile(realDbPath);
  if (dbMtimeMs === null) {
    return {
      check: "database",
      status: "fail",
      cause: "database-missing",
      repair: `Atuin history database not found at ${shownDbPath}. Run a shell command or atuin import to initialize it.`,
    };
  }

  const walMtimeMs = await statMtimeIfFile(`${realDbPath}-wal`);
  const newestMtimeMs =
    walMtimeMs !== null ? Math.max(dbMtimeMs, walMtimeMs) : dbMtimeMs;

  if (
    isDatabaseFresh({
      nowMs: deps.now().getTime(),
      newestMtimeMs,
    })
  ) {
    return {
      check: "database",
      status: "ok",
      cause: "database-fresh",
    };
  }
  return {
    check: "database",
    status: "warn",
    cause: "database-stale",
    repair: `Atuin history database at ${shownDbPath} has not been updated in over 24 hours; verify your shell hook is active.`,
  };
}

function envWithoutAtuinSession(
  env: Readonly<Record<string, string | undefined>>,
): Readonly<Record<string, string | undefined>> {
  const cleaned: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key !== "ATUIN_SESSION") {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export async function checkAgentRead(
  deps: DoctorCheckDeps,
): Promise<DoctorFinding> {
  const outcome = await readHistory(
    { kind: "recent", limit: 1 },
    {
      programs: deps.programs,
      boundary: deps.boundary,
      env: envWithoutAtuinSession(deps.env),
      cwd: deps.cwd,
      execArgv: deps.execArgv,
      deadlines: { atuin: deps.deadlines.atuin },
    },
  );
  if (outcome.ok) {
    return {
      check: "agent-read",
      status: "ok",
      cause: "agent-read-ok",
    };
  }
  return buildAgentReadFailureFinding(outcome);
}
