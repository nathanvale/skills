import { isCandidateNameFormat, parseCandidateName } from "./brands.ts";
import type { CandidateName, EpochMilliseconds, RdapTld } from "./brands.ts";

export type PrimaryRegistry = "npm" | "pypi" | "crates";

export type RawNameCandidate = {
  readonly name: string;
  readonly territory: string;
};

export type NameCandidate = {
  readonly name: CandidateName;
  readonly territory: string;
};

export type AvailabilityStatus =
  | "free"
  | "taken"
  | "rate-limited"
  | "unknown"
  | "skipped";

export type ExactGitHubRepo = {
  readonly fullName: string;
  readonly stars: number;
  readonly language: string | null;
  readonly pushedAt: string | null;
  readonly archived: boolean;
  readonly description: string;
};

export type RdapDomainStatus = {
  readonly domain: string;
  readonly tld: RdapTld;
  readonly status: AvailabilityStatus;
};

type HygieneFlag =
  | "silent-letter-cluster"
  | "double-consonant"
  | "too-long"
  | "too-short"
  | "non-ascii-or-punctuation";

type ScreenOutcome = "survivor" | "triage" | "cut" | "needs-recheck";

export type CandidateScreenRecord = {
  readonly name: string;
  readonly territory: string;
  readonly metaphone: string;
  readonly hygieneFlags: readonly HygieneFlag[];
  readonly pathCollision: boolean;
  readonly manCollision: boolean;
  readonly brewCollision: boolean;
  readonly primaryRegistry: AvailabilityStatus;
  readonly similarNameHits: readonly string[];
  readonly similarNameStatus: AvailabilityStatus;
  readonly githubAccount: AvailabilityStatus;
  readonly githubExactRepos: readonly ExactGitHubRepo[];
  readonly githubRepoSearchStatus: AvailabilityStatus;
  readonly secondaryRegistries: Readonly<Record<string, AvailabilityStatus>>;
  readonly rdapDomains: readonly RdapDomainStatus[];
  readonly outcome: ScreenOutcome;
  readonly cutReasons: readonly string[];
  readonly triageReasons: readonly string[];
};

type ParseCandidatesOutcome =
  | { readonly ok: true; readonly entries: readonly NameCandidate[] }
  | { readonly ok: false; readonly reason: string };

const SILENT_CLUSTER_PATTERN = /^(kn|gn|wr|ps|pn|pt|mn)|mb$|gh|quoin|quipu/;
const DOUBLE_LETTER_PATTERN = /([bcdfghjklmnpqrstvwxyz])\1/;

const RDAP_ENDPOINTS: Readonly<Record<RdapTld, string>> = {
  dev: "https://pubapi.registry.google/rdap/domain/",
  app: "https://pubapi.registry.google/rdap/domain/",
  com: "https://rdap.verisign.com/com/v1/domain/",
  sh: "https://rdap.identitydigital.services/rdap/domain/",
  io: "https://rdap.identitydigital.services/rdap/domain/",
};

function compareStrings(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function deduplicateCandidates(
  entries: readonly RawNameCandidate[],
): readonly NameCandidate[] {
  const seen = new Set<string>();
  const unique: NameCandidate[] = [];
  for (const entry of entries) {
    const parsed = parseCandidateName(entry.name);
    if (parsed === null || seen.has(parsed.value)) continue;
    seen.add(parsed.value);
    unique.push({ name: parsed, territory: entry.territory });
  }
  return unique;
}

export function readOwnProperty(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function parseArrayEntry(item: unknown): RawNameCandidate | null {
  if (typeof item === "string") {
    return { name: item, territory: "default" };
  }
  const rawName = readOwnProperty(item, "name");
  const rawTerritory = readOwnProperty(item, "territory");
  if (typeof rawName !== "string") return null;
  if (rawTerritory !== undefined && typeof rawTerritory !== "string") {
    return null;
  }
  return {
    name: rawName,
    territory: typeof rawTerritory === "string" ? rawTerritory : "default",
  };
}

function parseJsonArray(parsed: readonly unknown[]): ParseCandidatesOutcome {
  const entries: RawNameCandidate[] = [];
  for (const item of parsed) {
    const entry = parseArrayEntry(item);
    if (entry === null) {
      return {
        ok: false,
        reason:
          "JSON array entries must be strings or objects with a string name.",
      };
    }
    entries.push(entry);
  }
  return { ok: true, entries: deduplicateCandidates(entries) };
}

function parseJsonTerritoryMap(parsed: object): ParseCandidatesOutcome {
  const entries: RawNameCandidate[] = [];
  for (const [territory, list] of Object.entries(parsed)) {
    if (!Array.isArray(list)) {
      return {
        ok: false,
        reason: `Territory "${territory}" must map to an array of candidate strings.`,
      };
    }
    for (const item of list) {
      if (typeof item !== "string") {
        return {
          ok: false,
          reason: `Territory "${territory}" contains a non-string candidate.`,
        };
      }
      entries.push({ name: item, territory });
    }
  }
  return { ok: true, entries: deduplicateCandidates(entries) };
}

function toUnknownArray(value: unknown): readonly unknown[] | null {
  if (!Array.isArray(value)) return null;
  const items: unknown[] = [];
  for (const item of value) {
    items.push(item);
  }
  return items;
}

function extractRecheckArray(parsed: unknown): readonly unknown[] | null {
  const direct = toUnknownArray(readOwnProperty(parsed, "needsRecheck"));
  if (direct !== null) return direct;
  const fromData = toUnknownArray(
    readOwnProperty(readOwnProperty(parsed, "data"), "needsRecheck"),
  );
  if (fromData !== null) return fromData;
  return toUnknownArray(
    readOwnProperty(
      readOwnProperty(readOwnProperty(parsed, "result"), "data"),
      "needsRecheck",
    ),
  );
}

function parseJsonCandidates(options: {
  readonly parsed: unknown;
  readonly retryRecheck: boolean;
}): ParseCandidatesOutcome {
  if (options.retryRecheck) {
    const recheck = extractRecheckArray(options.parsed);
    if (recheck === null) {
      return {
        ok: false,
        reason:
          "Input for --retry-recheck must be a prior product-naming screen --json output containing needsRecheck.",
      };
    }
    return parseJsonArray(recheck);
  }
  if (Array.isArray(options.parsed)) {
    return parseJsonArray(options.parsed);
  }
  if (typeof options.parsed === "object" && options.parsed !== null) {
    return parseJsonTerritoryMap(options.parsed);
  }
  return {
    ok: false,
    reason:
      "Input JSON must be a string array, object array, or territory-to-array map.",
  };
}

export function parseCandidatesText(
  text: string,
  options?: { readonly retryRecheck?: boolean },
): ParseCandidatesOutcome {
  const retryRecheck = options?.retryRecheck === true;
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { ok: true, entries: [] };
  }
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return parseJsonCandidates({ parsed, retryRecheck });
    } catch {
      return { ok: false, reason: "Input file contains malformed JSON." };
    }
  }
  if (retryRecheck) {
    return {
      ok: false,
      reason:
        "Input for --retry-recheck must be JSON from a prior product-naming screen --json run.",
    };
  }
  const entries: RawNameCandidate[] = [];
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    entries.push({ name: line, territory: "default" });
  }
  return { ok: true, entries: deduplicateCandidates(entries) };
}

export function similarNameVariants(name: CandidateName): readonly string[] {
  const value = name.value;
  if (value.length < 6) return [];
  const variants = new Set<string>();
  const end = value.length - 3;
  for (let index = 3; index <= end; index += 1) {
    const left = value.slice(0, index);
    const right = value.slice(index);
    variants.add(`${left}-${right}`);
    variants.add(`${left}_${right}`);
    variants.add(`${left}.${right}`);
  }
  return [...variants].sort(compareStrings);
}

export function hygieneFlagsFor(name: string): readonly HygieneFlag[] {
  const flags: HygieneFlag[] = [];
  if (!isCandidateNameFormat(name)) {
    flags.push("non-ascii-or-punctuation");
  }
  if (name.length < 4) flags.push("too-short");
  if (name.length > 10) flags.push("too-long");
  if (SILENT_CLUSTER_PATTERN.test(name)) flags.push("silent-letter-cluster");
  if (DOUBLE_LETTER_PATTERN.test(name)) flags.push("double-consonant");
  return flags;
}

export function classifyStatusFromHttp(status: number): AvailabilityStatus {
  if (status === 404) return "free";
  if (status === 200 || status === 301 || status === 302) return "taken";
  if (status === 429 || status === 403) return "rate-limited";
  return "unknown";
}

export function secondaryRegistriesFor(
  primary: PrimaryRegistry,
): readonly PrimaryRegistry[] {
  const all: readonly PrimaryRegistry[] = ["npm", "pypi", "crates"];
  return all.filter((registry) => registry !== primary);
}

type ScreenOutcomeInput = {
  readonly pathCollision: boolean;
  readonly manCollision: boolean;
  readonly brewCollision: boolean;
  readonly primaryRegistry: AvailabilityStatus;
  readonly similarNameHits: readonly string[];
  readonly similarNameStatus: AvailabilityStatus;
  readonly githubAccount: AvailabilityStatus;
  readonly githubExactRepos: readonly ExactGitHubRepo[];
  readonly githubRepoSearchStatus: AvailabilityStatus;
  readonly secondaryRegistries: Readonly<Record<string, AvailabilityStatus>>;
  readonly rdapDomains: readonly RdapDomainStatus[];
  readonly nowMs: EpochMilliseconds;
};

const ACTIVE_REPO_WINDOW_MS = 365 * 24 * 60 * 60 * 1000;

function isUncertainStatus(status: AvailabilityStatus): boolean {
  return status === "rate-limited" || status === "unknown";
}

function isActiveGitHubRepo(
  repo: ExactGitHubRepo,
  nowMs: EpochMilliseconds,
): boolean {
  if (repo.archived) return false;
  if (repo.stars > 0) return true;
  if (repo.pushedAt === null) return false;
  const pushedMs = Date.parse(repo.pushedAt);
  if (Number.isNaN(pushedMs)) return false;
  return nowMs.value - pushedMs <= ACTIVE_REPO_WINDOW_MS;
}

function collectHardCutReasons(
  input: ScreenOutcomeInput,
  hasActiveRepo: boolean,
): readonly string[] {
  const cutReasons: string[] = [];
  if (input.pathCollision) cutReasons.push("path-collision");
  if (input.manCollision) cutReasons.push("manpage-collision");
  if (input.brewCollision) cutReasons.push("homebrew-collision");
  if (input.primaryRegistry === "taken") cutReasons.push("primary-registry");
  if (input.similarNameHits.length > 0) cutReasons.push("npm-similar-name");
  if (input.githubAccount === "taken") cutReasons.push("github-account");
  if (hasActiveRepo) cutReasons.push("github-exact-repo");
  return cutReasons;
}

function collectTriageReasons(
  input: ScreenOutcomeInput,
  hasInactiveRepo: boolean,
): readonly string[] {
  const triageReasons: string[] = [];
  if (hasInactiveRepo) triageReasons.push("github-inactive-repo");
  for (const [registry, status] of Object.entries(input.secondaryRegistries)) {
    if (status === "taken") triageReasons.push(`secondary-${registry}`);
  }
  return triageReasons;
}

export function evaluateScreenOutcome(input: ScreenOutcomeInput): {
  readonly outcome: ScreenOutcome;
  readonly cutReasons: readonly string[];
  readonly triageReasons: readonly string[];
} {
  const activeCount = input.githubExactRepos.filter((repo) =>
    isActiveGitHubRepo(repo, input.nowMs),
  ).length;
  const inactiveCount = input.githubExactRepos.length - activeCount;
  const cutReasons = collectHardCutReasons(input, activeCount > 0);
  const triageReasons = collectTriageReasons(input, inactiveCount > 0);

  if (cutReasons.length > 0) {
    return { outcome: "cut", cutReasons, triageReasons };
  }
  const hasUncertainSecondary = Object.values(input.secondaryRegistries).some(
    isUncertainStatus,
  );
  const hasUncertainCheck =
    isUncertainStatus(input.primaryRegistry) ||
    isUncertainStatus(input.similarNameStatus) ||
    isUncertainStatus(input.githubAccount) ||
    isUncertainStatus(input.githubRepoSearchStatus) ||
    hasUncertainSecondary;
  if (hasUncertainCheck) {
    return { outcome: "needs-recheck", cutReasons: [], triageReasons };
  }
  if (triageReasons.length > 0) {
    return { outcome: "triage", cutReasons: [], triageReasons };
  }
  return { outcome: "survivor", cutReasons: [], triageReasons: [] };
}

export function rdapUrlForDomain(options: {
  readonly name: CandidateName;
  readonly tld: RdapTld;
}): string {
  const domain = `${options.name.value}.${options.tld}`;
  return `${RDAP_ENDPOINTS[options.tld]}${encodeURIComponent(domain)}`;
}
