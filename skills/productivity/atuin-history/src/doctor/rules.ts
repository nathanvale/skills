import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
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

export function resolveRealPathWithAncestors(targetPath: string): string {
  const absolute = resolve(targetPath);
  const tailSegments: string[] = [];
  let cursor = absolute;

  while (true) {
    try {
      const resolved = realpathSync(cursor);
      return tailSegments.length === 0
        ? resolved
        : join(resolved, ...tailSegments.reverse());
    } catch {
      const parent = dirname(cursor);
      if (parent === cursor) {
        return absolute;
      }
      tailSegments.push(basename(cursor));
      cursor = parent;
    }
  }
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

function isInsideRealPath(parentPath: string, childPath: string): boolean {
  const parentSegments = splitPathSegments(
    resolveRealPathWithAncestors(parentPath),
  );
  const childSegments = splitPathSegments(
    resolveRealPathWithAncestors(childPath),
  );
  return hasSegmentPrefix(parentSegments, childSegments);
}

export function displayPath(
  home: string | undefined,
  targetPath: string,
): string {
  const normalizedHome = nonEmptyEnv(home);
  if (normalizedHome === undefined) {
    return basename(targetPath);
  }
  const homeSegments = splitPathSegments(
    resolveRealPathWithAncestors(normalizedHome),
  );
  const targetSegments = splitPathSegments(
    resolveRealPathWithAncestors(targetPath),
  );
  if (!hasSegmentPrefix(homeSegments, targetSegments)) {
    return basename(targetPath);
  }
  const relativeSegments = targetSegments.slice(homeSegments.length);
  return relativeSegments.length === 0
    ? "~"
    : `~/${relativeSegments.join("/")}`;
}

type RouteEnv = Readonly<Record<string, string | undefined>>;

function nonEmptyEnv(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function classifyInstallRoute(
  realBinaryPath: string,
  env: RouteEnv,
): AtuinInstallRoute {
  const home = nonEmptyEnv(env.HOME);
  if (
    home !== undefined &&
    isInsideRealPath(join(home, ".atuin", "bin"), realBinaryPath)
  ) {
    return "installer";
  }

  const miseDataDir =
    nonEmptyEnv(env.MISE_DATA_DIR) ??
    (home !== undefined ? join(home, ".local", "share", "mise") : undefined);
  if (
    miseDataDir !== undefined &&
    isInsideRealPath(miseDataDir, realBinaryPath)
  ) {
    return nonEmptyEnv(env.MISE_GLOBAL_CONFIG_FILE) !== undefined
      ? "mise-managed"
      : "mise";
  }

  const homebrewPrefix =
    nonEmptyEnv(env.HOMEBREW_PREFIX) ?? ["", "opt", "homebrew"].join("/");
  if (isInsideRealPath(homebrewPrefix, realBinaryPath)) {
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
