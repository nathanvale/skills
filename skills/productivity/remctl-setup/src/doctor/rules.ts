import { delimiter, isAbsolute, join } from "node:path";
import type {
  AgentReportCheck,
  AgentReportOutcome,
} from "../agent-report/rules.ts";
import { CRASH_REPAIR } from "../causes.ts";
import type { DoctorFinding, DoctorStatus } from "./finding.ts";
import type { LatestReleaseFact } from "./version.ts";
import { assembleVersionFinding } from "./version.ts";

const MCP_DUPLICATE_REASON_PHRASE =
  "duplicates the connection the RemCTL plugin already provides";

const AUTOMATION_TARGET_NOT_RUNNING_TOKEN = "targetNotRunning";

const AUTOMATION_TARGET_NOT_RUNNING_REPAIR = "open -g -a Reminders";

const NOT_INSTALLED_REPAIR =
  "Download RemCTL-arm64.dmg from the latest release and open 'Install RemCTL' (Intel: clone viticci/remctl, run `xcode-select --install`, then `./install.sh --from-source --bootstrap`).";

const NOT_REMCTL_REPAIR =
  "Install RemCTL or put its commands folder first on PATH.";

const CLIENT_PYTHON_REPAIR =
  "Put Python 3.10 or newer first on PATH (`xcode-select --install` provides /usr/bin/python3).";

const NOT_READY_REPAIR =
  "Run `remctl onboard --json --no-mcp`, then complete the attended steps it reports.";

const BY_HAND_REPAIR = "Run `remctl doctor --for-agent` by hand.";

type WhichLookup = (
  binary: string,
  options: { readonly PATH: string },
) => string | null;

export type IdentityFact =
  | { readonly kind: "ok"; readonly version: string }
  | { readonly kind: "not-remctl" }
  | { readonly kind: "client-python-failed" }
  | { readonly kind: "crashed" };

export type DoctorFacts = {
  readonly installed:
    | { readonly kind: "found"; readonly path: string }
    | { readonly kind: "missing" }
    | { readonly kind: "crashed" };
  readonly identity: IdentityFact | null;
  readonly latestRelease: LatestReleaseFact | null;
  readonly agentReport:
    | AgentReportOutcome
    | { readonly kind: "crashed" }
    | null;
};

function candidateFolders(
  env: Readonly<Record<string, string | undefined>>,
): readonly string[] {
  const folders: string[] = [];
  const binDir = env.REMCTL_BIN_DIR;
  if (
    typeof binDir === "string" &&
    binDir.length > 0 &&
    !binDir.includes(delimiter) &&
    isAbsolute(binDir)
  ) {
    folders.push(binDir);
  }
  const home = env.HOME;
  if (
    typeof home === "string" &&
    home.length > 0 &&
    !home.includes(delimiter) &&
    isAbsolute(home)
  ) {
    folders.push(join(home, "bin"));
    folders.push(join(home, ".local", "bin"));
  }
  const pathEnv = env.PATH;
  if (typeof pathEnv === "string" && pathEnv.length > 0) {
    for (const segment of pathEnv.split(delimiter)) {
      if (segment.length > 0 && isAbsolute(segment)) {
        folders.push(segment);
      }
    }
  }
  return folders;
}

export function resolveRemctlExecutable(
  env: Readonly<Record<string, string | undefined>>,
  which: WhichLookup = Bun.which,
): string | null {
  for (const folder of candidateFolders(env)) {
    const found = which("remctl", { PATH: folder });
    if (found !== null && isAbsolute(found) && !found.includes("=")) {
      return found;
    }
  }
  return null;
}

export function parseRemctlVersion(stdout: string): string | null {
  if (!/^\d+\.\d+\.\d+\s*$/.test(stdout)) return null;
  return stdout.trim();
}

export function isPythonClientShebang(firstLine: string): boolean {
  return firstLine.trimEnd() === "#!/usr/bin/env python3";
}

function shouldUnsetEnvKey(key: string): boolean {
  return (
    key.startsWith("REMCTL_") ||
    key.startsWith("PYTHON") ||
    key === "XDG_CONFIG_HOME"
  );
}

export function buildEnvWrapperArgs(
  env: Readonly<Record<string, string | undefined>>,
  executablePath: string,
  args: readonly string[],
): readonly string[] {
  const unsetKeySet = new Set(Object.keys(env).filter(shouldUnsetEnvKey));
  unsetKeySet.add("XDG_CONFIG_HOME");
  const unsetKeys = [...unsetKeySet].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const result: string[] = [];
  for (const key of unsetKeys) {
    result.push("-u", key);
  }
  result.push(
    "REMCTL_SKIP_ONBOARD=1",
    "PYTHONDONTWRITEBYTECODE=1",
    executablePath,
    ...args,
  );
  return result;
}

function reducePathToken(
  token: string,
  stripTrailingPunctuation: boolean,
): string {
  if (stripTrailingPunctuation) {
    const dotSegmentMatch = /\/(\.\.?)([.,:;!?]*)$/.exec(token);
    if (dotSegmentMatch !== null) {
      return `${dotSegmentMatch[1] ?? ""}${dotSegmentMatch[2] ?? ""}`;
    }
  }
  const punctuationMatch = stripTrailingPunctuation
    ? /([.,:;!?]+)$/.exec(token)
    : null;
  const suffix = punctuationMatch?.[1] ?? "";
  const rawPath =
    suffix.length > 0 ? token.slice(0, token.length - suffix.length) : token;
  if (/^~[^/]*\/+$/.test(rawPath)) return `~/${suffix}`;
  const trimmed = rawPath.replace(/\/+$/, "");
  const segments = trimmed.split("/").filter((part) => part.length > 0);
  const last = segments.at(-1);
  if (last === undefined) return `${rawPath}${suffix}`;
  if (last.startsWith("~")) return `~/${suffix}`;
  return `${last}${suffix}`;
}

const SPACED_PATH_BOUNDARY_PATTERN =
  /[\n;)\]}>"'`]|,\s|\s+(?:\/|~|\.\.?\/|[a-zA-Z][a-zA-Z0-9+.-]*:\/\/)/;

const PATH_TAIL_STOP_PATTERN = /[\s"'`)\]>};]/;

const FILE_URI_PREFIX_PATTERN = /^[fF][iI][lL][eE]:\/\//;

function findSpacedPathEnd(text: string, start: number): number {
  const rest = text.slice(start);
  const boundaryMatch = SPACED_PATH_BOUNDARY_PATTERN.exec(rest);
  const tail =
    boundaryMatch !== null ? rest.slice(0, boundaryMatch.index) : rest;
  const lastSlash = tail.lastIndexOf("/");
  if (lastSlash === -1) return start;
  let end = start + lastSlash + 1;
  const limit = start + tail.length;
  while (end < limit) {
    const ch = text.charAt(end);
    if (PATH_TAIL_STOP_PATTERN.test(ch)) break;
    end += 1;
  }
  return end;
}

const CLEAN_PATHS_PATTERN =
  /((?![fF][iI][lL][eE]:\/\/)[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s"'`)\]>};]+)|"(?:[fF][iI][lL][eE]:\/\/)?(\/[^"\n]+|~[^"/\n]*\/[^"\n]*)"|'(?:[fF][iI][lL][eE]:\/\/)?(\/[^'\n]+|~[^'/\n]*\/[^'\n]*)'|`(?:[fF][iI][lL][eE]:\/\/)?(\/[^`\n]+|~[^`/\n]*\/[^`\n]*)`|(?<=^|[\s"'`([={<:,;])(?:[fF][iI][lL][eE]:\/\/)?(?:~[^\s"'`)\]>};/\n]*\/[^\s"'`)\]>};]*|\/[^\s"'`)\]>};]+)/g;

export function cleanPathsInText(text: string): string {
  const matcher = new RegExp(CLEAN_PATHS_PATTERN.source, "g");
  let result = "";
  let cursor = 0;
  let match = matcher.exec(text);
  while (match !== null) {
    const matchStart = match.index;
    const matchText = match[0] ?? "";
    const url = match[1];
    const doubleQuoted = match[2];
    const singleQuoted = match[3];
    const backtickQuoted = match[4];
    result += text.slice(cursor, matchStart);
    if (url !== undefined) {
      result += url;
      cursor = matchStart + matchText.length;
    } else if (doubleQuoted !== undefined) {
      result += `"${reducePathToken(doubleQuoted, false)}"`;
      cursor = matchStart + matchText.length;
    } else if (singleQuoted !== undefined) {
      result += `'${reducePathToken(singleQuoted, false)}'`;
      cursor = matchStart + matchText.length;
    } else if (backtickQuoted !== undefined) {
      result += `\`${reducePathToken(backtickQuoted, false)}\``;
      cursor = matchStart + matchText.length;
    } else {
      const extendedEnd = findSpacedPathEnd(
        text,
        matchStart + matchText.length,
      );
      const rawToken = text
        .slice(matchStart, extendedEnd)
        .replace(FILE_URI_PREFIX_PATTERN, "");
      result += reducePathToken(rawToken, true);
      cursor = extendedEnd;
      matcher.lastIndex = extendedEnd;
    }
    match = matcher.exec(text);
  }
  result += text.slice(cursor);
  return result;
}

function okFinding(check: string): DoctorFinding {
  return { check, status: "ok", cause: null, repair: null };
}

function skippedFinding(check: string): DoctorFinding {
  return { check, status: "skipped", cause: null, repair: null };
}

function failFinding(
  check: string,
  cause: string,
  repair: string,
): DoctorFinding {
  return { check, status: "fail", cause, repair };
}

function mapRemctlCheck(check: AgentReportCheck): DoctorFinding {
  const status: DoctorStatus =
    check.status === "warn" || check.status === "warning" ? "warn" : "fail";
  if (
    check.name === "mcp_clients" &&
    check.detail.includes(MCP_DUPLICATE_REASON_PHRASE)
  ) {
    return {
      check: "remctl:mcp_clients",
      status,
      cause: "mcp-duplicate",
      repair: "remctl mcp remove --client claude-code",
    };
  }
  if (
    check.name === "automation" &&
    check.detail.includes(AUTOMATION_TARGET_NOT_RUNNING_TOKEN)
  ) {
    return {
      check: "remctl:automation",
      status,
      cause: check.name,
      repair: AUTOMATION_TARGET_NOT_RUNNING_REPAIR,
    };
  }
  const repair =
    check.fix !== null && check.fix.trim().length > 0
      ? cleanPathsInText(check.fix)
      : BY_HAND_REPAIR;
  return {
    check: `remctl:${check.name}`,
    status,
    cause: check.name,
    repair,
  };
}

function assembleIdentityAndLater(
  facts: DoctorFacts,
): readonly DoctorFinding[] {
  if (facts.identity === null || facts.identity.kind === "crashed") {
    return [
      failFinding("identity", "check-crashed", CRASH_REPAIR),
      skippedFinding("version"),
      skippedFinding("ready"),
    ];
  }
  switch (facts.identity.kind) {
    case "not-remctl":
      return [
        failFinding("identity", "not-remctl", NOT_REMCTL_REPAIR),
        skippedFinding("version"),
        skippedFinding("ready"),
      ];
    case "client-python-failed":
      return [
        failFinding("identity", "client-python-failed", CLIENT_PYTHON_REPAIR),
        skippedFinding("version"),
        skippedFinding("ready"),
      ];
    case "ok":
      return [
        okFinding("identity"),
        assembleVersionFinding(
          facts.identity.version,
          facts.latestRelease,
          facts.agentReport,
        ),
        ...assembleReportFindings(facts.agentReport),
      ];
    default: {
      const unhandled: never = facts.identity;
      return unhandled;
    }
  }
}

function assembleReportFindings(
  outcome: DoctorFacts["agentReport"],
): readonly DoctorFinding[] {
  if (outcome === null || outcome.kind === "crashed") {
    return [failFinding("ready", "check-crashed", CRASH_REPAIR)];
  }
  switch (outcome.kind) {
    case "failed":
      return [failFinding("ready", outcome.cause, outcome.repair)];
    case "parsed": {
      const isReady = outcome.report.ready && outcome.report.fullReady;
      const readyFinding = isReady
        ? okFinding("ready")
        : failFinding("ready", "not-ready", NOT_READY_REPAIR);
      const childFindings: DoctorFinding[] = [];
      for (const item of outcome.report.checks) {
        if (item.status === "ok") continue;
        if (item.name === "effective_access" && !isReady) continue;
        childFindings.push(mapRemctlCheck(item));
      }
      return [readyFinding, ...childFindings];
    }
    default: {
      const unhandled: never = outcome;
      return unhandled;
    }
  }
}

export function assembleFindings(facts: DoctorFacts): readonly DoctorFinding[] {
  switch (facts.installed.kind) {
    case "missing":
      return [
        failFinding("installed", "not-installed", NOT_INSTALLED_REPAIR),
        skippedFinding("identity"),
        skippedFinding("version"),
        skippedFinding("ready"),
      ];
    case "crashed":
      return [
        failFinding("installed", "check-crashed", CRASH_REPAIR),
        skippedFinding("identity"),
        skippedFinding("version"),
        skippedFinding("ready"),
      ];
    case "found":
      return [okFinding("installed"), ...assembleIdentityAndLater(facts)];
    default: {
      const unhandled: never = facts.installed;
      return unhandled;
    }
  }
}
