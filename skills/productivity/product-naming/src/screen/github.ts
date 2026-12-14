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

export async function searchExactGitHubRepos(options: {
  readonly fetchLike: FetchLike;
  readonly name: CandidateName;
  readonly headers: Readonly<Record<string, string>>;
  readonly timeoutMs: Milliseconds;
  readonly nowMs: EpochMilliseconds;
}): Promise<{
  readonly status: AvailabilityStatus;
  readonly repos: readonly ExactGitHubRepo[];
  readonly suggestedDelayMs: Milliseconds | null;
}> {
  try {
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(options.name.value)}+in:name&sort=stars&per_page=10`;
    const response = await options.fetchLike(url, {
      method: "GET",
      headers: options.headers,
      signal: AbortSignal.timeout(options.timeoutMs.value),
    });
    const suggestedDelayMs = suggestedDelayFromHeaders({
      response,
      nowMs: options.nowMs,
    });
    if (response.status === 429 || response.status === 403) {
      return { status: "rate-limited", repos: [], suggestedDelayMs };
    }
    if (!response.ok) {
      return { status: "unknown", repos: [], suggestedDelayMs };
    }
    const items = readOwnProperty(await response.json(), "items");
    if (!Array.isArray(items)) {
      return { status: "free", repos: [], suggestedDelayMs };
    }
    const repos: ExactGitHubRepo[] = [];
    for (const item of items) {
      const parsed = parseRepoItem(item, options.name);
      if (parsed !== null) repos.push(parsed);
    }
    return {
      status: repos.length === 0 ? "free" : "taken",
      repos,
      suggestedDelayMs,
    };
  } catch {
    return { status: "unknown", repos: [], suggestedDelayMs: null };
  }
}
