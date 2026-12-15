import { makeMilliseconds } from "./brands.ts";
import type { EpochMilliseconds, Milliseconds } from "./brands.ts";
import {
  checkGitHubAccount,
  githubHeadersFor,
  searchExactGitHubRepos,
} from "./github.ts";
import { loadHomebrewIndex } from "./homebrew.ts";
import type { HomebrewIndex } from "./homebrew.ts";
import { metaphoneKey } from "./metaphone.ts";
import type {
  GitHubTokenResolution,
  PathBoundary,
  ProgramsInspector,
  ScreenPorts,
} from "./ports.ts";
import { checkNpmSimilar, checkRdapDomains, checkRegistry } from "./probes.ts";
import {
  evaluateScreenOutcome,
  hygieneFlagsFor,
  secondaryRegistriesFor,
} from "./rules.ts";
import type {
  AvailabilityStatus,
  CandidateScreenRecord,
  ExactGitHubRepo,
  NameCandidate,
  PrimaryRegistry,
  RdapDomainStatus,
} from "./rules.ts";

type ScreenRunOptions = {
  readonly candidates: readonly [NameCandidate, ...NameCandidate[]];
  readonly primary: PrimaryRegistry;
  readonly skipBrew: boolean;
  readonly skipGithubRepos: boolean;
  readonly skipRdap: boolean;
  readonly limitRepoChecks: number;
  readonly repoSearchDelayMs: Milliseconds;
  readonly githubAuth: GitHubTokenResolution;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly programs: ProgramsInspector;
  readonly boundary: PathBoundary;
  readonly ports: ScreenPorts;
};

type ScreenRunReport = {
  readonly primary: PrimaryRegistry;
  readonly githubAuth: "authenticated" | "unauthenticated";
  readonly brewIndexLoaded: boolean;
  readonly totalCandidates: number;
  readonly survivors: readonly CandidateScreenRecord[];
  readonly triage: readonly CandidateScreenRecord[];
  readonly needsRecheck: readonly CandidateScreenRecord[];
  readonly cut: readonly CandidateScreenRecord[];
};

const FETCH_TIMEOUT_MS = makeMilliseconds(8_000);
const USER_AGENT = "nathanvale-skills-product-naming/0.2.0";
const BATCH_SIZE = 15;
const EMPTY_NAMES: ReadonlySet<string> = new Set<string>();

type PreliminaryRecord = {
  readonly entry: NameCandidate;
  readonly pathCollision: boolean;
  readonly manCollision: boolean;
  readonly brewCollision: boolean;
  readonly primaryRegistry: AvailabilityStatus;
  readonly similarNameHits: readonly string[];
  readonly similarNameStatus: AvailabilityStatus;
  readonly githubAccount: AvailabilityStatus;
};

type EnrichmentExtras = {
  readonly githubExactRepos: readonly ExactGitHubRepo[];
  readonly githubRepoSearchStatus: AvailabilityStatus;
  readonly secondaryRegistries: Readonly<Record<string, AvailabilityStatus>>;
  readonly rdapDomains: readonly RdapDomainStatus[];
};

function buildScreenRecord(options: {
  readonly prelim: PreliminaryRecord;
  readonly extras: EnrichmentExtras;
  readonly nowMs: EpochMilliseconds;
}): CandidateScreenRecord {
  const { prelim, extras, nowMs } = options;
  const judged = evaluateScreenOutcome({
    pathCollision: prelim.pathCollision,
    manCollision: prelim.manCollision,
    brewCollision: prelim.brewCollision,
    primaryRegistry: prelim.primaryRegistry,
    similarNameHits: prelim.similarNameHits,
    similarNameStatus: prelim.similarNameStatus,
    githubAccount: prelim.githubAccount,
    githubExactRepos: extras.githubExactRepos,
    githubRepoSearchStatus: extras.githubRepoSearchStatus,
    secondaryRegistries: extras.secondaryRegistries,
    rdapDomains: extras.rdapDomains,
    nowMs,
  });
  return {
    name: prelim.entry.name.value,
    territory: prelim.entry.territory,
    metaphone: metaphoneKey(prelim.entry.name.value),
    hygieneFlags: hygieneFlagsFor(prelim.entry.name.value),
    pathCollision: prelim.pathCollision,
    manCollision: prelim.manCollision,
    brewCollision: prelim.brewCollision,
    primaryRegistry: prelim.primaryRegistry,
    similarNameHits: prelim.similarNameHits,
    similarNameStatus: prelim.similarNameStatus,
    githubAccount: prelim.githubAccount,
    githubExactRepos: extras.githubExactRepos,
    githubRepoSearchStatus: extras.githubRepoSearchStatus,
    secondaryRegistries: extras.secondaryRegistries,
    rdapDomains: extras.rdapDomains,
    outcome: judged.outcome,
    cutReasons: judged.cutReasons,
    triageReasons: judged.triageReasons,
  };
}

function makeShortCircuitPrelim(options: {
  readonly entry: NameCandidate;
  readonly pathCollision?: boolean;
  readonly brewCollision?: boolean;
  readonly primaryRegistry?: AvailabilityStatus;
  readonly githubAccount?: AvailabilityStatus;
}): PreliminaryRecord {
  return {
    entry: options.entry,
    pathCollision: options.pathCollision ?? false,
    manCollision: false,
    brewCollision: options.brewCollision ?? false,
    primaryRegistry: options.primaryRegistry ?? "skipped",
    similarNameHits: [],
    similarNameStatus: "skipped",
    githubAccount: options.githubAccount ?? "skipped",
  };
}

async function runPreliminaryCandidate(options: {
  readonly entry: NameCandidate;
  readonly runOptions: ScreenRunOptions;
  readonly pathBins: ReadonlySet<string>;
  readonly brewNames: ReadonlySet<string>;
  readonly ghHeaders: Readonly<Record<string, string>>;
}): Promise<PreliminaryRecord> {
  const { entry, runOptions, pathBins, brewNames, ghHeaders } = options;
  const pathCollision = pathBins.has(entry.name.value);
  const brewCollision = brewNames.has(entry.name.value);
  if (pathCollision || brewCollision) {
    return makeShortCircuitPrelim({ entry, pathCollision, brewCollision });
  }
  const primaryRegistry = await checkRegistry({
    fetchLike: runOptions.ports.fetch,
    registry: runOptions.primary,
    packageName: entry.name.value,
    userAgent: USER_AGENT,
    timeoutMs: FETCH_TIMEOUT_MS,
  });
  if (primaryRegistry !== "free") {
    return makeShortCircuitPrelim({ entry, primaryRegistry });
  }
  const githubAccount = await checkGitHubAccount({
    fetchLike: runOptions.ports.fetch,
    name: entry.name,
    headers: ghHeaders,
    timeoutMs: FETCH_TIMEOUT_MS,
  });
  if (githubAccount !== "free") {
    return makeShortCircuitPrelim({ entry, primaryRegistry, githubAccount });
  }
  const [similarNameProbe, manCollision] = await Promise.all([
    runOptions.primary === "npm"
      ? checkNpmSimilar({
          fetchLike: runOptions.ports.fetch,
          name: entry.name,
          userAgent: USER_AGENT,
          timeoutMs: FETCH_TIMEOUT_MS,
        })
      : Promise.resolve({ hits: [], status: "skipped" as const }),
    runOptions.ports.hasManpage({
      name: entry.name,
      programs: runOptions.programs,
      boundary: runOptions.boundary,
      env: runOptions.env,
    }),
  ]);
  return {
    entry,
    pathCollision: false,
    manCollision,
    brewCollision: false,
    primaryRegistry,
    similarNameHits: similarNameProbe.hits,
    similarNameStatus: similarNameProbe.status,
    githubAccount,
  };
}

function isPreliminaryClean(record: PreliminaryRecord): boolean {
  return (
    !record.pathCollision &&
    !record.brewCollision &&
    !record.manCollision &&
    record.primaryRegistry === "free" &&
    record.similarNameHits.length === 0 &&
    (record.similarNameStatus === "free" ||
      record.similarNameStatus === "skipped") &&
    record.githubAccount === "free"
  );
}

async function enrichSurvivor(options: {
  readonly prelim: PreliminaryRecord;
  readonly runOptions: ScreenRunOptions;
  readonly ghHeaders: Readonly<Record<string, string>>;
  readonly repoSearchMode: "enabled" | "skipped";
  readonly nowMs: EpochMilliseconds;
}): Promise<{
  readonly record: CandidateScreenRecord;
  readonly suggestedDelayMs: Milliseconds | null;
}> {
  const { prelim, runOptions, ghHeaders, repoSearchMode, nowMs } = options;
  const secondaryList = secondaryRegistriesFor(runOptions.primary);
  const secondaryEntries: readonly (readonly [
    PrimaryRegistry,
    AvailabilityStatus,
  ])[] = await Promise.all(
    secondaryList.map(
      async (
        registry,
      ): Promise<readonly [PrimaryRegistry, AvailabilityStatus]> => [
        registry,
        await checkRegistry({
          fetchLike: runOptions.ports.fetch,
          registry,
          packageName: prelim.entry.name.value,
          userAgent: USER_AGENT,
          timeoutMs: FETCH_TIMEOUT_MS,
        }),
      ],
    ),
  );
  const secondaryRegistries: Record<string, AvailabilityStatus> = {};
  for (const [key, value] of secondaryEntries) {
    secondaryRegistries[key] = value;
  }
  const repoResult =
    repoSearchMode === "enabled"
      ? await searchExactGitHubRepos({
          fetchLike: runOptions.ports.fetch,
          name: prelim.entry.name,
          headers: ghHeaders,
          timeoutMs: FETCH_TIMEOUT_MS,
          now: runOptions.ports.now,
          sleep: runOptions.ports.sleep,
        })
      : { status: "skipped" as const, repos: [], suggestedDelayMs: null };
  const rdapDomains = runOptions.skipRdap
    ? []
    : await checkRdapDomains({
        fetchLike: runOptions.ports.fetch,
        name: prelim.entry.name,
        userAgent: USER_AGENT,
        timeoutMs: FETCH_TIMEOUT_MS,
      });
  return {
    record: buildScreenRecord({
      prelim,
      extras: {
        githubExactRepos: repoResult.repos,
        githubRepoSearchStatus: repoResult.status,
        secondaryRegistries,
        rdapDomains,
      },
      nowMs,
    }),
    suggestedDelayMs: repoResult.suggestedDelayMs,
  };
}

async function collectPreliminaries(options: {
  readonly runOptions: ScreenRunOptions;
  readonly pathBins: ReadonlySet<string>;
  readonly brewNames: ReadonlySet<string>;
  readonly ghHeaders: Readonly<Record<string, string>>;
}): Promise<readonly PreliminaryRecord[]> {
  const prelims: PreliminaryRecord[] = [];
  const { candidates } = options.runOptions;
  for (let start = 0; start < candidates.length; start += BATCH_SIZE) {
    const slice = candidates.slice(start, start + BATCH_SIZE);
    const batch = await Promise.all(
      slice.map((entry) =>
        runPreliminaryCandidate({
          entry,
          runOptions: options.runOptions,
          pathBins: options.pathBins,
          brewNames: options.brewNames,
          ghHeaders: options.ghHeaders,
        }),
      ),
    );
    for (const item of batch) prelims.push(item);
  }
  return prelims;
}

type ScreenBuckets = {
  readonly survivors: CandidateScreenRecord[];
  readonly triage: CandidateScreenRecord[];
  readonly needsRecheck: CandidateScreenRecord[];
  readonly cut: CandidateScreenRecord[];
};

function classifyIntoBuckets(
  record: CandidateScreenRecord,
  buckets: ScreenBuckets,
): void {
  switch (record.outcome) {
    case "survivor":
      buckets.survivors.push(record);
      return;
    case "triage":
      buckets.triage.push(record);
      return;
    case "needs-recheck":
      buckets.needsRecheck.push(record);
      return;
    case "cut":
      buckets.cut.push(record);
      return;
    default: {
      const unhandled: never = record.outcome;
      throw new Error(`Unexpected screen outcome: ${String(unhandled)}`);
    }
  }
}

const EMPTY_EXTRAS: EnrichmentExtras = {
  githubExactRepos: [],
  githubRepoSearchStatus: "skipped",
  secondaryRegistries: {},
  rdapDomains: [],
};

function resolveNextDelay(
  baseDelay: Milliseconds,
  suggested: Milliseconds | null,
): Milliseconds {
  if (baseDelay.value === 0 || suggested === null) return baseDelay;
  return suggested.value > baseDelay.value ? suggested : baseDelay;
}

export async function runKnockoutScreen(
  options: ScreenRunOptions,
): Promise<ScreenRunReport> {
  const nowMs = options.ports.now();
  const pathBins = options.ports.listPathBinaries(options.env);
  const brewIndex: HomebrewIndex = options.skipBrew
    ? { status: "unavailable" }
    : await loadHomebrewIndex({
        fetchLike: options.ports.fetch,
        userAgent: USER_AGENT,
        timeoutMs: FETCH_TIMEOUT_MS,
      });
  const brewNames =
    brewIndex.status === "unavailable" ? EMPTY_NAMES : brewIndex.names;
  const ghHeaders = githubHeadersFor({
    auth: options.githubAuth,
    userAgent: USER_AGENT,
  });
  const prelims = await collectPreliminaries({
    runOptions: options,
    pathBins,
    brewNames,
    ghHeaders,
  });
  const buckets: ScreenBuckets = {
    survivors: [],
    triage: [],
    needsRecheck: [],
    cut: [],
  };
  let repoChecksRun = 0;
  let nextDelayMs = options.repoSearchDelayMs;

  for (const prelim of prelims) {
    if (!isPreliminaryClean(prelim)) {
      classifyIntoBuckets(
        buildScreenRecord({ prelim, extras: EMPTY_EXTRAS, nowMs }),
        buckets,
      );
      continue;
    }
    const repoSearchMode =
      !options.skipGithubRepos && repoChecksRun < options.limitRepoChecks
        ? "enabled"
        : "skipped";
    if (
      repoSearchMode === "enabled" &&
      repoChecksRun > 0 &&
      nextDelayMs.value > 0
    ) {
      await options.ports.sleep(nextDelayMs);
    }
    if (repoSearchMode === "enabled") repoChecksRun += 1;
    const enriched = await enrichSurvivor({
      prelim,
      runOptions: options,
      ghHeaders,
      repoSearchMode,
      nowMs,
    });
    nextDelayMs = resolveNextDelay(
      options.repoSearchDelayMs,
      enriched.suggestedDelayMs,
    );
    classifyIntoBuckets(enriched.record, buckets);
  }

  return {
    primary: options.primary,
    githubAuth: options.githubAuth.status,
    brewIndexLoaded: brewIndex.status === "loaded",
    totalCandidates: options.candidates.length,
    survivors: buckets.survivors,
    triage: buckets.triage,
    needsRecheck: buckets.needsRecheck,
    cut: buckets.cut,
  };
}
