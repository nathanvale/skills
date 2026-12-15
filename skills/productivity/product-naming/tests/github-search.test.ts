import { describe, expect, test } from "bun:test";
import {
  makeEpochMilliseconds,
  makeMilliseconds,
  parseCandidateName,
} from "../src/screen/brands.ts";
import type { CandidateName, Milliseconds } from "../src/screen/brands.ts";
import { searchExactGitHubRepos } from "../src/screen/github.ts";
import type { FetchLike, HttpResponseLike } from "../src/screen/ports.ts";
import { createFakePorts, runCli } from "./support/fake-ports.ts";

function mustName(raw: string): CandidateName {
  const parsed = parseCandidateName(raw);
  if (parsed === null) throw new Error(`Invalid candidate name: ${raw}`);
  return parsed;
}

function makeResponse(options: {
  readonly status: number;
  readonly body: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}): HttpResponseLike {
  return {
    status: options.status,
    ok: options.status >= 200 && options.status < 300,
    json: () => Promise.resolve(options.body),
    getHeader: (name) => options.headers?.[name.toLowerCase()] ?? null,
    cancel: () => Promise.resolve(),
  };
}

describe("GitHub exact-name repo search pagination, payload validation, and clock", () => {
  test("finds an exact-name repository on page 2 via Link rel=next", async () => {
    const requestedUrls: string[] = [];
    const fetchLike: FetchLike = (url) => {
      requestedUrls.push(url);
      if (requestedUrls.length === 1) {
        return Promise.resolve(
          makeResponse({
            status: 200,
            body: {
              total_count: 2,
              incomplete_results: false,
              items: [
                { name: "other-rollpin", full_name: "org/other-rollpin" },
              ],
            },
            headers: {
              link: '<https://api.github.com/search/repositories?q=rollpin+in%3Aname&sort=stars&per_page=100&page=2>; rel="next"',
            },
          }),
        );
      }
      return Promise.resolve(
        makeResponse({
          status: 200,
          body: {
            total_count: 2,
            incomplete_results: false,
            items: [
              {
                name: "rollpin",
                full_name: "acme/rollpin",
                stargazers_count: 5,
                language: "TypeScript",
                pushed_at: "2026-09-01T00:00:00Z",
                archived: false,
                description: "Exact match on page 2",
              },
            ],
          },
        }),
      );
    };

    const result = await searchExactGitHubRepos({
      fetchLike,
      name: mustName("rollpin"),
      headers: {},
      timeoutMs: makeMilliseconds(5_000),
      now: () => makeEpochMilliseconds(Date.parse("2026-10-01T00:00:00Z")),
    });

    expect(requestedUrls.length).toBe(2);
    expect(result.status).toBe("taken");
    expect(result.repos.map((repo) => repo.fullName)).toEqual(["acme/rollpin"]);
  });

  test("returns unknown when pagination hits the page cap without finding an exact match", async () => {
    let pageCalls = 0;
    const fetchLike: FetchLike = () => {
      pageCalls += 1;
      return Promise.resolve(
        makeResponse({
          status: 200,
          body: {
            total_count: 9_999,
            incomplete_results: false,
            items: [
              {
                name: `rollpin-extra-${String(pageCalls)}`,
                full_name: `org/rollpin-extra-${String(pageCalls)}`,
              },
            ],
          },
          headers: {
            link: `<https://api.github.com/search/repositories?q=rollpin+in%3Aname&sort=stars&per_page=100&page=${String(pageCalls + 1)}>; rel="next"`,
          },
        }),
      );
    };

    const result = await searchExactGitHubRepos({
      fetchLike,
      name: mustName("rollpin"),
      headers: {},
      timeoutMs: makeMilliseconds(5_000),
      now: () => makeEpochMilliseconds(Date.parse("2026-10-01T00:00:00Z")),
    });

    expect(pageCalls).toBeGreaterThan(1);
    expect(result.status).toBe("unknown");
    expect(result.repos).toEqual([]);
  });

  test("returns unknown when incomplete_results is true, preserving any matched repos", async () => {
    const emptyIncomplete = await searchExactGitHubRepos({
      fetchLike: () =>
        Promise.resolve(
          makeResponse({
            status: 200,
            body: { total_count: 0, incomplete_results: true, items: [] },
          }),
        ),
      name: mustName("stempost"),
      headers: {},
      timeoutMs: makeMilliseconds(5_000),
      now: () => makeEpochMilliseconds(Date.parse("2026-10-01T00:00:00Z")),
    });
    expect(emptyIncomplete.status).toBe("unknown");
    expect(emptyIncomplete.repos).toEqual([]);

    const partialMatch = await searchExactGitHubRepos({
      fetchLike: () =>
        Promise.resolve(
          makeResponse({
            status: 200,
            body: {
              total_count: 1,
              incomplete_results: true,
              items: [
                {
                  name: "stempost",
                  full_name: "acme/stempost",
                  stargazers_count: 0,
                  archived: true,
                },
              ],
            },
          }),
        ),
      name: mustName("stempost"),
      headers: {},
      timeoutMs: makeMilliseconds(5_000),
      now: () => makeEpochMilliseconds(Date.parse("2026-10-01T00:00:00Z")),
    });
    expect(partialMatch.status).toBe("unknown");
    expect(partialMatch.repos.map((repo) => repo.fullName)).toEqual([
      "acme/stempost",
    ]);
  });

  test("returns unknown for malformed or missing items payloads", async () => {
    const missingItems = await searchExactGitHubRepos({
      fetchLike: () => Promise.resolve(makeResponse({ status: 200, body: {} })),
      name: mustName("stempost"),
      headers: {},
      timeoutMs: makeMilliseconds(5_000),
      now: () => makeEpochMilliseconds(Date.parse("2026-10-01T00:00:00Z")),
    });
    expect(missingItems.status).toBe("unknown");

    const badIncompleteFlag = await searchExactGitHubRepos({
      fetchLike: () =>
        Promise.resolve(
          makeResponse({
            status: 200,
            body: { incomplete_results: "yes", items: [] },
          }),
        ),
      name: mustName("stempost"),
      headers: {},
      timeoutMs: makeMilliseconds(5_000),
      now: () => makeEpochMilliseconds(Date.parse("2026-10-01T00:00:00Z")),
    });
    expect(badIncompleteFlag.status).toBe("unknown");
  });

  test("computes GitHub rate-limit reset delay from a fresh clock reading", async () => {
    const startMs = Date.parse("2026-10-01T00:00:00Z");
    let currentMs = startMs;
    const sleepCalls: number[] = [];
    const basePorts = createFakePorts({});
    const resetSeconds = String(Math.floor((startMs + 20_000) / 1000));

    const ports = {
      ...basePorts,
      now: () => makeEpochMilliseconds(currentMs),
      sleep: (ms: Milliseconds) => {
        sleepCalls.push(ms.value);
        return Promise.resolve();
      },
      fetch: (url: string, init: Parameters<FetchLike>[1]) => {
        if (url.includes("api.github.com/users/")) {
          currentMs = startMs + 12_000;
        }
        if (url.includes("api.github.com/search/repositories")) {
          return Promise.resolve(
            makeResponse({
              status: 200,
              body: { total_count: 0, incomplete_results: false, items: [] },
              headers: {
                "x-ratelimit-remaining": "0",
                "x-ratelimit-reset": resetSeconds,
              },
            }),
          );
        }
        return basePorts.fetch(url, init);
      },
    };

    const result = await runCli(
      ports,
      [
        "screen",
        "--name",
        "stempost",
        "--name",
        "sandlark",
        "--skip-brew",
        "--skip-rdap",
      ],
      { repoSearchDelayMs: makeMilliseconds(1_000) },
    );

    expect(result.exitCode).toBe(0);
    expect(sleepCalls).toEqual([8_000]);
  });
});
