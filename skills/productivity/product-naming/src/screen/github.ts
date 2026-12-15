import { makeMilliseconds } from "./brands.ts";
import type {
  CandidateName,
  EpochMilliseconds,
  Milliseconds,
} from "./brands.ts";
import type {
  FetchLike,
  GitHubTokenResolution,
  HttpResponseLike,
} from "./ports.ts";
import { classifyStatusFromHttp, readOwnProperty } from "./rules.ts";
import type { AvailabilityStatus, ExactGitHubRepo } from "./rules.ts";

const MAX_SUGGESTED_DELAY_MS = 60_000;
const SEARCH_PER_PAGE = 100;
const MAX_SEARCH_PAGES = 5;

function buildSearchUrl(name: CandidateName, page: number): string {
  return `https://api.github.com/search/repositories?q=${encodeURIComponent(name.value)}+in:name&sort=stars&per_page=${String(SEARCH_PER_PAGE)}&page=${String(page)}`;
}

function parseNextLinkUrl(
  linkHeader: string | null | undefined,
): string | null {
  if (linkHeader === undefined || linkHeader === null) return null;
  for (const segment of linkHeader.split(",")) {
    const parts = segment.split(";").map((part) => part.trim());
    const urlToken = parts[0];
    if (
      urlToken === undefined ||
      !urlToken.startsWith("<") ||
      !urlToken.endsWith(">")
    ) {
      continue;
    }
    const isNext = parts
      .slice(1)
      .some((param) => param === 'rel="next"' || param === "rel=next");
    if (!isNext) continue;
    const candidateUrl = urlToken.slice(1, -1);
    if (candidateUrl.startsWith("https://api.github.com/")) {
      return candidateUrl;
    }
  }
  return null;
}

type ParsedSearchPayload =
  | {
      readonly ok: true;
      readonly items: readonly unknown[];
      readonly incompleteResults: boolean;
      readonly totalCount: number | null;
    }
  | { readonly ok: false };

function parseSearchPayload(payload: unknown): ParsedSearchPayload {
  const items = readOwnProperty(payload, "items");
  if (!Array.isArray(items)) return { ok: false };
  const rawIncomplete = readOwnProperty(payload, "incomplete_results");
  if (rawIncomplete !== undefined && typeof rawIncomplete !== "boolean") {
    return { ok: false };
  }
  const rawTotal = readOwnProperty(payload, "total_count");
  const totalCount =
    typeof rawTotal === "number" && Number.isFinite(rawTotal) ? rawTotal : null;
  return {
    ok: true,
    items,
    incompleteResults: rawIncomplete === true,
    totalCount,
  };
}

function nextSearchPageUrl(options: {
  readonly response: HttpResponseLike;
  readonly name: CandidateName;
  readonly nextPage: number;
  readonly totalCount: number | null;
  readonly collectedItems: number;
  readonly pageItemCount: number;
}): string | null {
  const fromHeader = parseNextLinkUrl(options.response.getHeader?.("link"));
  if (fromHeader !== null) return fromHeader;
  if (
    options.totalCount !== null &&
    options.totalCount > options.collectedItems &&
    options.pageItemCount > 0
  ) {
    return buildSearchUrl(options.name, options.nextPage);
  }
  return null;
}

function suggestedDelayFromHeaders(options: {
  readonly response: HttpResponseLike;
  readonly nowMs: EpochMilliseconds;
}): Milliseconds | null {
  const retryAfter = options.response.getHeader?.("retry-after");
  if (retryAfter !== undefined && retryAfter !== null) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      return makeMilliseconds(Math.min(seconds * 1000, MAX_SUGGESTED_DELAY_MS));
    }
  }
  const remaining = options.response.getHeader?.("x-ratelimit-remaining");
  if (remaining === "0") {
    const resetHeader = options.response.getHeader?.("x-ratelimit-reset");
    const resetSeconds = Number(resetHeader);
    if (Number.isFinite(resetSeconds)) {
      const waitMs = resetSeconds * 1000 - options.nowMs.value;
      if (waitMs > 0) {
        return makeMilliseconds(Math.min(waitMs, MAX_SUGGESTED_DELAY_MS));
      }
    }
  }
  return null;
}

function readStringOrNull(value: unknown, key: string): string | null {
  const field = readOwnProperty(value, key);
  return typeof field === "string" ? field : null;
}

function parseRepoItem(
  item: unknown,
  candidateName: CandidateName,
): ExactGitHubRepo | null {
  const rawName = readStringOrNull(item, "name");
  if (rawName === null || rawName.toLowerCase() !== candidateName.value) {
    return null;
  }
  const fullName = readStringOrNull(item, "full_name") ?? rawName;
  const rawStars = readOwnProperty(item, "stargazers_count");
  const description = readStringOrNull(item, "description") ?? "";
  return {
    fullName,
    stars: typeof rawStars === "number" ? rawStars : 0,
    language: readStringOrNull(item, "language"),
    pushedAt: readStringOrNull(item, "pushed_at"),
    archived: readOwnProperty(item, "archived") === true,
    description: description.slice(0, 120),
  };
}

export function githubHeadersFor(options: {
  readonly auth: GitHubTokenResolution;
  readonly userAgent: string;
}): Readonly<Record<string, string>> {
  const base: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": options.userAgent,
  };
  if (options.auth.status === "authenticated") {
    base["Authorization"] = `Bearer ${options.auth.token}`;
  }
  return base;
}

export async function checkGitHubAccount(options: {
  readonly fetchLike: FetchLike;
  readonly name: CandidateName;
  readonly headers: Readonly<Record<string, string>>;
  readonly timeoutMs: Milliseconds;
}): Promise<AvailabilityStatus> {
  try {
    const response = await options.fetchLike(
      `https://api.github.com/users/${encodeURIComponent(options.name.value)}`,
      {
        method: "HEAD",
        headers: options.headers,
        redirect: "manual",
        signal: AbortSignal.timeout(options.timeoutMs.value),
      },
    );
    return classifyStatusFromHttp(response.status);
  } catch {
    return "unknown";
  }
}

type SearchPageOutcome =
  | {
      readonly ok: true;
      readonly matchedRepos: readonly ExactGitHubRepo[];
      readonly itemCount: number;
      readonly incompleteResults: boolean;
      readonly totalCount: number | null;
      readonly nextUrl: string | null;
      readonly suggestedDelayMs: Milliseconds | null;
    }
  | {
      readonly ok: false;
      readonly status: "rate-limited" | "unknown";
      readonly suggestedDelayMs: Milliseconds | null;
    };

async function fetchSearchPage(options: {
  readonly fetchLike: FetchLike;
  readonly url: string;
  readonly name: CandidateName;
  readonly headers: Readonly<Record<string, string>>;
  readonly timeoutMs: Milliseconds;
  readonly now: () => EpochMilliseconds;
  readonly nextPage: number;
  readonly collectedBeforePage: number;
}): Promise<SearchPageOutcome> {
  const response = await options.fetchLike(options.url, {
    method: "GET",
    headers: options.headers,
    signal: AbortSignal.timeout(options.timeoutMs.value),
  });
  const suggestedDelayMs = suggestedDelayFromHeaders({
    response,
    nowMs: options.now(),
  });
  if (response.status === 429 || response.status === 403) {
    return { ok: false, status: "rate-limited", suggestedDelayMs };
  }
  if (!response.ok) {
    return { ok: false, status: "unknown", suggestedDelayMs };
  }
  const parsed = parseSearchPayload(await response.json());
  if (!parsed.ok) {
    return { ok: false, status: "unknown", suggestedDelayMs };
  }
  const matchedRepos: ExactGitHubRepo[] = [];
  for (const item of parsed.items) {
    const matched = parseRepoItem(item, options.name);
    if (matched !== null) matchedRepos.push(matched);
  }
  const collectedItems = options.collectedBeforePage + parsed.items.length;
  const nextUrl = nextSearchPageUrl({
    response,
    name: options.name,
    nextPage: options.nextPage,
    totalCount: parsed.totalCount,
    collectedItems,
    pageItemCount: parsed.items.length,
  });
  return {
    ok: true,
    matchedRepos,
    itemCount: parsed.items.length,
    incompleteResults: parsed.incompleteResults,
    totalCount: parsed.totalCount,
    nextUrl,
    suggestedDelayMs,
  };
}

function finalizeSearchStatus(options: {
  readonly incomplete: boolean;
  readonly truncated: boolean;
  readonly repoCount: number;
}): AvailabilityStatus {
  if (options.incomplete || options.truncated) return "unknown";
  return options.repoCount === 0 ? "free" : "taken";
}

function resolveNextStep(options: {
  readonly nextUrl: string | null;
  readonly totalCount: number | null;
  readonly collectedItems: number;
  readonly pagesFetched: number;
}): { readonly nextUrl: string | null; readonly truncated: boolean } {
  if (options.nextUrl === null) {
    const truncated =
      options.totalCount !== null &&
      options.totalCount > options.collectedItems;
    return { nextUrl: null, truncated };
  }
  if (options.pagesFetched >= MAX_SEARCH_PAGES) {
    return { nextUrl: null, truncated: true };
  }
  return { nextUrl: options.nextUrl, truncated: false };
}

async function pauseBetweenPages(options: {
  readonly pagesFetched: number;
  readonly delayMs: Milliseconds | null;
  readonly sleep: ((milliseconds: Milliseconds) => Promise<void>) | undefined;
}): Promise<void> {
  if (options.pagesFetched === 0 || options.delayMs === null) return;
  if (options.delayMs.value <= 0 || options.sleep === undefined) return;
  await options.sleep(options.delayMs);
}

export async function searchExactGitHubRepos(options: {
  readonly fetchLike: FetchLike;
  readonly name: CandidateName;
  readonly headers: Readonly<Record<string, string>>;
  readonly timeoutMs: Milliseconds;
  readonly now: () => EpochMilliseconds;
  readonly sleep?: (milliseconds: Milliseconds) => Promise<void>;
}): Promise<{
  readonly status: AvailabilityStatus;
  readonly repos: readonly ExactGitHubRepo[];
  readonly suggestedDelayMs: Milliseconds | null;
}> {
  const repos: ExactGitHubRepo[] = [];
  let currentUrl: string | null = buildSearchUrl(options.name, 1);
  let collectedItems = 0;
  let pagesFetched = 0;
  let incomplete = false;
  let truncated = false;
  let lastSuggestedDelayMs: Milliseconds | null = null;

  try {
    while (currentUrl !== null) {
      await pauseBetweenPages({
        pagesFetched,
        delayMs: lastSuggestedDelayMs,
        sleep: options.sleep,
      });
      const page = await fetchSearchPage({
        fetchLike: options.fetchLike,
        url: currentUrl,
        name: options.name,
        headers: options.headers,
        timeoutMs: options.timeoutMs,
        now: options.now,
        nextPage: pagesFetched + 2,
        collectedBeforePage: collectedItems,
      });
      lastSuggestedDelayMs = page.suggestedDelayMs ?? lastSuggestedDelayMs;
      if (!page.ok) {
        return {
          status: page.status,
          repos,
          suggestedDelayMs: lastSuggestedDelayMs,
        };
      }
      incomplete = incomplete || page.incompleteResults;
      repos.push(...page.matchedRepos);
      collectedItems += page.itemCount;
      pagesFetched += 1;
      const step = resolveNextStep({
        nextUrl: page.nextUrl,
        totalCount: page.totalCount,
        collectedItems,
        pagesFetched,
      });
      truncated = truncated || step.truncated;
      currentUrl = step.nextUrl;
    }
    return {
      status: finalizeSearchStatus({
        incomplete,
        truncated,
        repoCount: repos.length,
      }),
      repos,
      suggestedDelayMs: lastSuggestedDelayMs,
    };
  } catch {
    return { status: "unknown", repos, suggestedDelayMs: lastSuggestedDelayMs };
  }
}
