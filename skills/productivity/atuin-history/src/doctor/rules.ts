import { basename } from "node:path";
import type { ReadHistoryOutcome } from "../history/read.ts";
import type { AtuinInstallRoute, DoctorFinding } from "./finding.ts";

export type SemverVersion = {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
};

export const MINIMUM_ATUIN_VERSION: SemverVersion = {
  major: 18,
  minor: 26,
  patch: 0,
};

export const MINIMUM_ATUIN_VERSION_STRING = formatSemver(MINIMUM_ATUIN_VERSION);

const STRICT_SEMVER_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const ATUIN_VERSION_LINE_PATTERN =
  /^(?:atuin\s+)?v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\s+.*)?$/;

function buildSemver(
  majorRaw: string | undefined,
  minorRaw: string | undefined,
  patchRaw: string | undefined,
): SemverVersion | null {
  if (
    majorRaw === undefined ||
    minorRaw === undefined ||
    patchRaw === undefined
  ) {
    return null;
  }
  const major = Number.parseInt(majorRaw, 10);
  const minor = Number.parseInt(minorRaw, 10);
  const patch = Number.parseInt(patchRaw, 10);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  return { major, minor, patch };
}

export function parseStrictSemver(raw: string): SemverVersion | null {
  const match = STRICT_SEMVER_PATTERN.exec(raw.trim());
  if (match === null) {
    return null;
  }
  return buildSemver(match[1], match[2], match[3]);
}

export function parseAtuinVersionOutput(stdout: string): SemverVersion | null {
  const firstLine = stdout.split(/\r?\n/, 1)[0]?.trim() ?? "";
  if (firstLine.length === 0) {
    return null;
  }
  const match = ATUIN_VERSION_LINE_PATTERN.exec(firstLine);
  if (match === null) {
    return null;
  }
  return buildSemver(match[1], match[2], match[3]);
}

function formatSemver(version: SemverVersion): string {
  return `${String(version.major)}.${String(version.minor)}.${String(version.patch)}`;
}

export function compareSemver(
  left: SemverVersion,
  right: SemverVersion,
): -1 | 0 | 1 {
  if (left.major !== right.major) {
    return left.major < right.major ? -1 : 1;
  }
  if (left.minor !== right.minor) {
    return left.minor < right.minor ? -1 : 1;
  }
  if (left.patch !== right.patch) {
    return left.patch < right.patch ? -1 : 1;
  }
  return 0;
}

function splitPathSegments(filePath: string): readonly string[] {
  return filePath.split(/[\\/]+/).filter((segment) => segment.length > 0);
}

function hasSegmentPrefix(
  parentSegments: readonly string[],
  childSegments: readonly string[],
): boolean {
  if (
    parentSegments.length === 0 ||
    childSegments.length < parentSegments.length
  ) {
    return false;
  }
  for (let index = 0; index < parentSegments.length; index += 1) {
    if (childSegments[index] !== parentSegments[index]) {
      return false;
    }
  }
  return true;
}

function isInsidePath(realParentPath: string, realChildPath: string): boolean {
  const parentSegments = splitPathSegments(realParentPath);
  const childSegments = splitPathSegments(realChildPath);
  return hasSegmentPrefix(parentSegments, childSegments);
}

export function nonEmptyEnv(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function displayPath(
  realHome: string | undefined,
  realTargetPath: string,
): string {
  const normalizedHome = nonEmptyEnv(realHome);
  if (normalizedHome === undefined) {
    return basename(realTargetPath);
  }
  const homeSegments = splitPathSegments(normalizedHome);
  const targetSegments = splitPathSegments(realTargetPath);
  if (!hasSegmentPrefix(homeSegments, targetSegments)) {
    return basename(realTargetPath);
  }
  const relativeSegments = targetSegments.slice(homeSegments.length);
  return relativeSegments.length === 0
    ? "~"
    : `~/${relativeSegments.join("/")}`;
}

export type ResolvedRouteRoots = {
  readonly installerBinDir: string | undefined;
  readonly miseDataDir: string | undefined;
  readonly miseGlobalConfigFile: string | undefined;
  readonly homebrewPrefix: string;
};

export function classifyInstallRoute(
  realBinaryPath: string,
  roots: ResolvedRouteRoots,
): AtuinInstallRoute {
  if (
    roots.installerBinDir !== undefined &&
    isInsidePath(roots.installerBinDir, realBinaryPath)
  ) {
    return "installer";
  }

  if (
    roots.miseDataDir !== undefined &&
    isInsidePath(roots.miseDataDir, realBinaryPath)
  ) {
    return nonEmptyEnv(roots.miseGlobalConfigFile) !== undefined
      ? "mise-managed"
      : "mise";
  }

  if (isInsidePath(roots.homebrewPrefix, realBinaryPath)) {
    return "homebrew";
  }

  return "other";
}

export function repairForRoute(options: {
  readonly route: AtuinInstallRoute;
  readonly pin: string;
  readonly home: string | undefined;
  readonly miseGlobalConfigFile: string | undefined;
}): string {
  switch (options.route) {
    case "installer":
      return `Run: atuin update --version ${options.pin} (installer builds only).`;
    case "mise-managed": {
      const renderedConfig =
        options.miseGlobalConfigFile !== undefined &&
        options.miseGlobalConfigFile.trim().length > 0
          ? displayPath(options.home, options.miseGlobalConfigFile)
          : "MISE_GLOBAL_CONFIG_FILE";
      return `Set atuin = "${options.pin}" in the source of ${renderedConfig} and re-apply.`;
    }
    case "mise":
      return `Run: mise use -g atuin@${options.pin}`;
    case "homebrew":
      return `Run: brew upgrade atuin (or use mise to pin ${options.pin} exactly).`;
    case "other":
      return `Install mise, then run: mise use -g atuin@${options.pin}`;
    default: {
      const unhandled: never = options.route;
      return unhandled;
    }
  }
}

type PinParseOutcome =
  | {
      readonly ok: true;
      readonly version: SemverVersion;
      readonly raw: string;
    }
  | { readonly ok: false; readonly kind: "malformed" };

export function parsePinToml(content: string): PinParseOutcome {
  let parsed: unknown;
  try {
    parsed = Bun.TOML.parse(content);
  } catch {
    return { ok: false, kind: "malformed" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, kind: "malformed" };
  }
  const tools: unknown = Reflect.get(parsed, "tools");
  if (typeof tools !== "object" || tools === null || Array.isArray(tools)) {
    return { ok: false, kind: "malformed" };
  }
  const atuin: unknown = Reflect.get(tools, "atuin");
  if (typeof atuin !== "string") {
    return { ok: false, kind: "malformed" };
  }
  const version = parseStrictSemver(atuin);
  if (version === null) {
    return { ok: false, kind: "malformed" };
  }
  return { ok: true, version, raw: formatSemver(version) };
}

export function buildPinComparisonFinding(options: {
  readonly installedVersion: SemverVersion;
  readonly pinVersion: SemverVersion;
  readonly pinRaw: string;
  readonly route: AtuinInstallRoute;
  readonly home: string | undefined;
  readonly miseGlobalConfigFile: string | undefined;
}): DoctorFinding {
  if (compareSemver(options.installedVersion, options.pinVersion) === 0) {
    return {
      check: "pin",
      status: "ok",
      cause: "pin-matched",
      route: options.route,
    };
  }
  return {
    check: "pin",
    status: "warn",
    cause: "pin-mismatch",
    route: options.route,
    repair: repairForRoute({
      route: options.route,
      pin: options.pinRaw,
      home: options.home,
      miseGlobalConfigFile: options.miseGlobalConfigFile,
    }),
  };
}

export function buildVersionComparisonFinding(options: {
  readonly pinVersion: SemverVersion;
  readonly latestVersion: SemverVersion;
  readonly home: string | undefined;
  readonly pinFile: string;
}): DoctorFinding {
  if (compareSemver(options.pinVersion, options.latestVersion) >= 0) {
    return {
      check: "version",
      status: "ok",
      cause: "up-to-date",
    };
  }
  return {
    check: "version",
    status: "warn",
    cause: "update-available",
    repair: `Raise atuin pin in ${displayPath(options.home, options.pinFile)} from ${formatSemver(options.pinVersion)} to ${formatSemver(options.latestVersion)}.`,
  };
}

export type SupportedShell = "zsh" | "bash" | "fish";

const REQUIRED_SEARCH_FILTERS = [
  "global",
  "host",
  "session",
  "directory",
  "workspace",
] as const;

const KNOWN_SEARCH_FILTERS: ReadonlySet<string> = new Set([
  ...REQUIRED_SEARCH_FILTERS,
  "session-preload",
]);

const CLIENT_DB_PATH_LINE_PATTERN = /^\s*client db path\s*:\s*(.+)$/i;

const DATABASE_FRESH_WINDOW_MS = 24 * 60 * 60 * 1_000;

export function parseSupportedShell(
  rawShell: string | undefined,
): SupportedShell | null {
  const normalized = nonEmptyEnv(rawShell);
  if (normalized === undefined) {
    return null;
  }
  const name = basename(normalized);
  if (name === "zsh" || name === "bash" || name === "fish") {
    return name;
  }
  return null;
}

export function hasActiveShellHook(content: string): boolean {
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trimStart();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }
    if (trimmed.includes("atuin init")) {
      return true;
    }
  }
  return false;
}

const SHELL_HOOK_LINES: Record<SupportedShell, string> = {
  zsh: 'eval "$(atuin init zsh)"',
  bash: 'eval "$(atuin init bash)"',
  fish: "atuin init fish | source",
};

export function shellHookInstallLine(shell: SupportedShell): string {
  return SHELL_HOOK_LINES[shell];
}

function extractStringArray(raw: unknown): readonly string[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const items: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      return null;
    }
    items.push(item.trim());
  }
  return items;
}

function parseBracketedFilters(trimmed: string): readonly string[] | null {
  try {
    const parsed: unknown = Bun.TOML.parse(`filters = ${trimmed}`);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      Object.keys(parsed).length === 1
    ) {
      const items = extractStringArray(Reflect.get(parsed, "filters"));
      return items !== null &&
        items.every((item) => KNOWN_SEARCH_FILTERS.has(item))
        ? items
        : null;
    }
    return null;
  } catch {
    if (!trimmed.endsWith("]")) {
      return null;
    }
    const inner = trimmed.slice(1, -1).trim();
    if (inner.length === 0) {
      return [];
    }
    const items = inner.split(",").map((item) => item.trim());
    return items.every((item) => KNOWN_SEARCH_FILTERS.has(item)) ? items : null;
  }
}

export function parseSearchFiltersOutput(
  stdout: string,
): readonly string[] | null {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.startsWith("[")) {
    return parseBracketedFilters(trimmed);
  }
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.length > 0 &&
    lines.every((line) => KNOWN_SEARCH_FILTERS.has(line))
    ? lines
    : null;
}

export function buildFiltersFinding(filters: readonly string[]): DoctorFinding {
  const present = new Set(filters);
  const missing = REQUIRED_SEARCH_FILTERS.filter((mode) => !present.has(mode));
  if (missing.length === 0) {
    return {
      check: "filters",
      status: "ok",
      cause: "filters-ok",
    };
  }
  return {
    check: "filters",
    status: "warn",
    cause: "filter-disabled",
    repair: `Add ${missing.join(", ")} to search.filters in Atuin config.`,
  };
}

export function parseAtuinInfoDbPath(stdout: string): string | null {
  for (const line of stdout.split(/\r?\n/)) {
    const match = CLIENT_DB_PATH_LINE_PATTERN.exec(line);
    if (match === null) {
      continue;
    }
    const rawValue = match[1]?.trim() ?? "";
    if (rawValue.length === 0) {
      return null;
    }
    if (rawValue.startsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(rawValue);
        return typeof parsed === "string" && parsed.trim().length > 0
          ? parsed.trim()
          : null;
      } catch {
        return null;
      }
    }
    return rawValue;
  }
  return null;
}

export function isDatabaseFresh(input: {
  readonly nowMs: number;
  readonly newestMtimeMs: number;
}): boolean {
  return input.nowMs - input.newestMtimeMs <= DATABASE_FRESH_WINDOW_MS;
}

const AGENT_READ_CAUSES: Record<
  Exclude<ReadHistoryOutcome, { readonly ok: true }>["kind"],
  Extract<DoctorFinding, { readonly status: "fail" }>["cause"]
> = {
  "no-env-file-required": "agent-read-no-env-file",
  "session-required": "agent-read-session-required",
  "atuin-not-found": "agent-read-atuin-not-found",
  "env-not-found": "agent-read-env-not-found",
  timeout: "agent-read-timeout",
  signal: "agent-read-signal",
  unconfirmed: "agent-read-unconfirmed",
  "output-truncated": "agent-read-output-truncated",
  "search-failed": "agent-read-failed",
  "malformed-output": "agent-read-malformed-output",
};

export function buildAgentReadFailureFinding(
  outcome: Exclude<ReadHistoryOutcome, { readonly ok: true }>,
): DoctorFinding {
  return {
    check: "agent-read",
    status: "fail",
    cause: AGENT_READ_CAUSES[outcome.kind],
    repair:
      outcome.kind === "no-env-file-required"
        ? "Run the CLI with bun --no-env-file."
        : "Run atuin search --style ndjson --limit 1 to verify Atuin can read history.",
  };
}
