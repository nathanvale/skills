import { readFile, stat } from "node:fs/promises";
import type { ProgramsCapability } from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import type { PathBoundary } from "../history/read.ts";
import type {
  DoctorCheckName,
  DoctorFinding,
  DoctorStatus,
} from "./finding.ts";
import { worstStatus } from "./finding.ts";
import type { ResolvedDoctorPaths } from "./paths.ts";
import { resolveDoctorPaths, resolveRealPathWithAncestors } from "./paths.ts";
import type { SemverVersion } from "./rules.ts";
import {
  MINIMUM_ATUIN_VERSION,
  MINIMUM_ATUIN_VERSION_STRING,
  buildPinComparisonFinding,
  buildVersionComparisonFinding,
  classifyInstallRoute,
  compareSemver,
  displayPath,
  parseAtuinVersionOutput,
  parsePinToml,
  parseStrictSemver,
  repairForRoute,
} from "./rules.ts";

const OUTPUT_LIMIT_BYTES = 1_048_576;
const SHUTDOWN_MILLISECONDS = 1_000;
const LATEST_RELEASE_MAX_BYTES = 262_144;
const PIN_FILE_MAX_BYTES = 16_384;

export type DoctorDeadlines = {
  readonly atuin: number;
  readonly lookup: number;
};

type RunDoctorDeps = {
  readonly programs: Pick<ProgramsCapability, "inspect">;
  readonly boundary: PathBoundary;
  readonly signal: AbortSignal;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly execArgv: readonly string[];
  readonly pinFile: string;
  readonly latestReleaseUrl: string;
  readonly deadlines: DoctorDeadlines;
};

type RunDoctorOutcome =
  | {
      readonly ok: true;
      readonly worst: DoctorStatus;
      readonly checks: readonly DoctorFinding[];
    }
  | { readonly ok: false; readonly kind: "no-env-file-required" };

type InstalledOutcome =
  | {
      readonly ok: true;
      readonly finding: DoctorFinding;
      readonly version: SemverVersion;
      readonly realBinaryPath: string;
    }
  | {
      readonly ok: false;
      readonly finding: DoctorFinding;
    };

type LoadedPin =
  | {
      readonly ok: true;
      readonly version: SemverVersion;
      readonly raw: string;
    }
  | {
      readonly ok: false;
      readonly kind: "missing" | "unreadable" | "malformed";
    };

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const code: unknown = Reflect.get(error, "code");
  return typeof code === "string" ? code : undefined;
}

async function loadPinFile(pinFile: string): Promise<LoadedPin> {
  let info;
  try {
    info = await stat(pinFile);
  } catch (error) {
    return readErrorCode(error) === "ENOENT"
      ? { ok: false, kind: "missing" }
      : { ok: false, kind: "unreadable" };
  }
  if (!info.isFile()) {
    return { ok: false, kind: "unreadable" };
  }
  if (info.size > PIN_FILE_MAX_BYTES) {
    return { ok: false, kind: "malformed" };
  }
  let content: string;
  try {
    content = await readFile(pinFile, "utf8");
  } catch (error) {
    return readErrorCode(error) === "ENOENT"
      ? { ok: false, kind: "missing" }
      : { ok: false, kind: "unreadable" };
  }
  const parsed = parsePinToml(content);
  if (!parsed.ok) {
    return { ok: false, kind: "malformed" };
  }
  return { ok: true, version: parsed.version, raw: parsed.raw };
}

function pinFailureFinding(
  kind: "missing" | "unreadable" | "malformed",
  home: string | undefined,
  pinFile: string,
): DoctorFinding {
  const shown = displayPath(home, pinFile);
  switch (kind) {
    case "missing":
      return {
        check: "pin",
        status: "fail",
        cause: "pin-missing",
        repair: `Restore ${shown} with [tools] atuin = "${MINIMUM_ATUIN_VERSION_STRING}".`,
      };
    case "unreadable":
      return {
        check: "pin",
        status: "fail",
        cause: "pin-unreadable",
        repair: `Make ${shown} readable with [tools] atuin = "${MINIMUM_ATUIN_VERSION_STRING}".`,
      };
    case "malformed":
      return {
        check: "pin",
        status: "fail",
        cause: "pin-malformed",
        repair: `Set [tools] atuin = "<major.minor.patch>" as a string in ${shown}.`,
      };
    default: {
      const unhandled: never = kind;
      return unhandled;
    }
  }
}

async function checkInstalled(
  deps: RunDoctorDeps,
  loadedPin: LoadedPin,
  resolvedPaths: ResolvedDoctorPaths,
): Promise<InstalledOutcome> {
  const atuinPath = Bun.which("atuin", { PATH: deps.env.PATH ?? "" });
  if (atuinPath === null || atuinPath.includes("=")) {
    return {
      ok: false,
      finding: {
        check: "installed",
        status: "fail",
        cause: "atuin-not-found",
        repair: `Install Atuin ${MINIMUM_ATUIN_VERSION_STRING} or newer and put it on PATH.`,
      },
    };
  }

  let executable;
  try {
    executable = deps.boundary.path(atuinPath);
  } catch {
    return {
      ok: false,
      finding: {
        check: "installed",
        status: "fail",
        cause: "atuin-not-found",
        repair: `Install Atuin ${MINIMUM_ATUIN_VERSION_STRING} or newer and put it on PATH.`,
      },
    };
  }

  const result = await deps.programs.inspect({
    executable,
    args: ["--version"],
    timeoutMilliseconds: deps.deadlines.atuin,
    shutdownMilliseconds: SHUTDOWN_MILLISECONDS,
    outputLimitBytes: OUTPUT_LIMIT_BYTES,
  });
  const details = programDetails(result);
  if (
    details?.timedOut === true ||
    result.exitCode !== 0 ||
    !result.terminationConfirmed ||
    details?.stdoutTruncated === true ||
    details?.stderrTruncated === true
  ) {
    return {
      ok: false,
      finding: {
        check: "installed",
        status: "fail",
        cause: "version-check-failed",
        repair:
          "Verify the atuin binary on PATH is executable and supports --version.",
      },
    };
  }

  const parsedVersion = parseAtuinVersionOutput(result.stdout);
  if (parsedVersion === null) {
    return {
      ok: false,
      finding: {
        check: "installed",
        status: "fail",
        cause: "version-unparseable",
        repair: `Install Atuin ${MINIMUM_ATUIN_VERSION_STRING} or newer and ensure atuin --version reports a semantic version.`,
      },
    };
  }

  const realBinaryPath = await resolveRealPathWithAncestors(
    atuinPath,
    deps.cwd,
  );
  if (compareSemver(parsedVersion, MINIMUM_ATUIN_VERSION) < 0) {
    const route = classifyInstallRoute(realBinaryPath, resolvedPaths);
    const targetPin =
      loadedPin.ok &&
      compareSemver(loadedPin.version, MINIMUM_ATUIN_VERSION) >= 0
        ? loadedPin.raw
        : MINIMUM_ATUIN_VERSION_STRING;
    return {
      ok: false,
      finding: {
        check: "installed",
        status: "fail",
        cause: "version-too-old",
        repair: repairForRoute({
          route,
          pin: targetPin,
          home: resolvedPaths.home,
          miseGlobalConfigFile: resolvedPaths.miseGlobalConfigFile,
        }),
      },
    };
  }

  return {
    ok: true,
    finding: {
      check: "installed",
      status: "ok",
      cause: "installed-ok",
    },
    version: parsedVersion,
    realBinaryPath,
  };
}

function checkPin(
  installed: InstalledOutcome,
  loadedPin: LoadedPin,
  resolvedPaths: ResolvedDoctorPaths,
): DoctorFinding {
  if (!installed.ok) {
    return {
      check: "pin",
      status: "skipped",
      cause: "installed-failed",
    };
  }
  if (!loadedPin.ok) {
    return pinFailureFinding(
      loadedPin.kind,
      resolvedPaths.home,
      resolvedPaths.pinFile,
    );
  }
  const route = classifyInstallRoute(installed.realBinaryPath, resolvedPaths);
  return buildPinComparisonFinding({
    installedVersion: installed.version,
    pinVersion: loadedPin.version,
    pinRaw: loadedPin.raw,
    route,
    home: resolvedPaths.home,
    miseGlobalConfigFile: resolvedPaths.miseGlobalConfigFile,
  });
}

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

async function checkVersion(
  loadedPin: LoadedPin,
  deps: RunDoctorDeps,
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

function crashedFinding(check: DoctorCheckName): DoctorFinding {
  return {
    check,
    status: "fail",
    cause: "check-crashed",
    repair: `Re-run atuin-history doctor; the ${check} check crashed unexpectedly.`,
  };
}

async function runSafeCheck(
  check: DoctorCheckName,
  action: () => Promise<DoctorFinding> | DoctorFinding,
): Promise<DoctorFinding> {
  try {
    return await action();
  } catch {
    return crashedFinding(check);
  }
}

export async function runDoctor(
  deps: RunDoctorDeps,
): Promise<RunDoctorOutcome> {
  if (!deps.execArgv.includes("--no-env-file")) {
    return { ok: false, kind: "no-env-file-required" };
  }

  const resolvedPaths = await resolveDoctorPaths({
    cwd: deps.cwd,
    env: deps.env,
    pinFile: deps.pinFile,
  });
  const loadedPin = await loadPinFile(resolvedPaths.pinFile);
  let installedOutcome: InstalledOutcome;
  try {
    installedOutcome = await checkInstalled(deps, loadedPin, resolvedPaths);
  } catch {
    installedOutcome = {
      ok: false,
      finding: crashedFinding("installed"),
    };
  }

  const pinFinding = await runSafeCheck("pin", () =>
    checkPin(installedOutcome, loadedPin, resolvedPaths),
  );
  const versionFinding = await runSafeCheck("version", () =>
    checkVersion(loadedPin, deps, resolvedPaths),
  );

  const checks: readonly DoctorFinding[] = [
    installedOutcome.finding,
    pinFinding,
    versionFinding,
  ];
  return {
    ok: true,
    worst: worstStatus(checks),
    checks,
  };
}
