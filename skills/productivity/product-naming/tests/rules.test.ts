import { describe, expect, test } from "bun:test";
import {
  MAX_TIMEOUT_MS,
  makeEpochMilliseconds,
  makeMilliseconds,
  parseCandidateName,
} from "../src/screen/brands.ts";
import type { CandidateName } from "../src/screen/brands.ts";
import {
  damerauLevenshtein,
  isVisualLookalike,
} from "../src/screen/distance.ts";
import { metaphoneKey } from "../src/screen/metaphone.ts";
import {
  classifyStatusFromHttp,
  deduplicateCandidates,
  evaluateScreenOutcome,
  hygieneFlagsFor,
  parseCandidatesText,
  rdapUrlForDomain,
  similarNameVariants,
} from "../src/screen/rules.ts";

function mustCandidateName(raw: string): CandidateName {
  const parsed = parseCandidateName(raw);
  if (parsed === null) {
    throw new Error(`Expected valid candidate name: ${raw}`);
  }
  return parsed;
}

describe("brands, candidate normalization, and parsing", () => {
  test("clamps Milliseconds to safe setTimeout bounds and validates CandidateName", () => {
    expect(makeMilliseconds(-50).value).toBe(0);
    expect(makeMilliseconds(Number.NaN).value).toBe(0);
    expect(makeMilliseconds(MAX_TIMEOUT_MS + 10_000).value).toBe(
      MAX_TIMEOUT_MS,
    );
    expect(makeMilliseconds(1_500).value).toBe(1_500);

    expect(parseCandidateName("  RollPin ")?.value).toBe("rollpin");
    expect(parseCandidateName("a")).toBeNull();
    expect(parseCandidateName("roll-pin")).toBeNull();
    expect(parseCandidateName("123abc")).toBeNull();
  });

  test("deduplicates entries preserving first territory", () => {
    const entries = deduplicateCandidates([
      { name: "Rollpin", territory: "joinery" },
      { name: "rollpin", territory: "other" },
      { name: "stempost", territory: "maritime" },
    ]);
    expect(
      entries.map((entry) => ({
        name: entry.name.value,
        territory: entry.territory,
      })),
    ).toEqual([
      { name: "rollpin", territory: "joinery" },
      { name: "stempost", territory: "maritime" },
    ]);
  });

  test("parses territory map JSON, string array JSON, and line lists", () => {
    const mapResult = parseCandidatesText(
      '{"joinery": ["rollpin", "queenpost"]}',
    );
    expect(mapResult.ok).toBe(true);
    if (mapResult.ok) {
      expect(
        mapResult.entries.map((entry) => ({
          name: entry.name.value,
          territory: entry.territory,
        })),
      ).toEqual([
        { name: "rollpin", territory: "joinery" },
        { name: "queenpost", territory: "joinery" },
      ]);
    }

    const arrayResult = parseCandidatesText('["silkoak", "sandlark"]');
    expect(arrayResult.ok).toBe(true);
    if (arrayResult.ok) {
      expect(arrayResult.entries.map((entry) => entry.name.value)).toEqual([
        "silkoak",
        "sandlark",
      ]);
    }

    const lineResult = parseCandidatesText("# comment\nrollpin\n\nstempost\n");
    expect(lineResult.ok).toBe(true);
    if (lineResult.ok) {
      expect(lineResult.entries.map((entry) => entry.name.value)).toEqual([
        "rollpin",
        "stempost",
      ]);
    }
  });

  test("rejects malformed JSON and non-array territory maps", () => {
    expect(parseCandidatesText("{bad json")).toEqual({
      ok: false,
      reason: "Input file contains malformed JSON.",
    });
    expect(parseCandidatesText('{"joinery": "rollpin"}').ok).toBe(false);
  });

  test("extracts needsRecheck entries from prior screen envelopes with retryRecheck", () => {
    const envelope = JSON.stringify({
      result: {
        data: {
          needsRecheck: [
            {
              name: "throttled",
              territory: "joinery",
              outcome: "needs-recheck",
            },
            {
              name: "recheckme",
              territory: "maritime",
              outcome: "needs-recheck",
            },
          ],
        },
      },
    });
    const parsed = parseCandidatesText(envelope, { retryRecheck: true });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(
        parsed.entries.map((entry) => ({
          name: entry.name.value,
          territory: entry.territory,
        })),
      ).toEqual([
        { name: "throttled", territory: "joinery" },
        { name: "recheckme", territory: "maritime" },
      ]);
    }
    expect(parseCandidatesText('["plain"]', { retryRecheck: true }).ok).toBe(
      false,
    );
    expect(parseCandidatesText("plain\n", { retryRecheck: true }).ok).toBe(
      false,
    );
  });
});

describe("similar-name variants, hygiene flags, metaphone, and lookalikes", () => {
  test("generates hyphen, underscore, and dot splits for names of length 6+", () => {
    expect(similarNameVariants(mustCandidateName("short"))).toEqual([]);
    const variants = similarNameVariants(mustCandidateName("rollpin"));
    expect(variants).toContain("roll-pin");
    expect(variants).toContain("roll_pin");
    expect(variants).toContain("roll.pin");
  });

  test("flags silent-letter clusters, double consonants, and excessive length", () => {
    expect(hygieneFlagsFor("knurl")).toContain("silent-letter-cluster");
    expect(hygieneFlagsFor("plumb")).toContain("silent-letter-cluster");
    expect(hygieneFlagsFor("rollpin")).toContain("double-consonant");
    expect(hygieneFlagsFor("superlongname")).toContain("too-long");
    expect(hygieneFlagsFor("stempost")).toEqual([]);
  });

  test("produces identical Metaphone keys for phonetic collisions", () => {
    expect(metaphoneKey("rollpin")).toBe(metaphoneKey("rolpin"));
    expect(metaphoneKey("stempost")).not.toBe(metaphoneKey("rollpin"));
    expect(metaphoneKey("sign")).toBe("SN");
    expect(metaphoneKey("sign")).toBe(metaphoneKey("sine"));
  });

  test("measures Damerau-Levenshtein distance and detects visual lookalikes", () => {
    expect(damerauLevenshtein("plankway", "planyway")).toBe(1);
    expect(damerauLevenshtein("tailband", "tailwind")).toBe(2);
    expect(damerauLevenshtein("rollpin", "rolplin")).toBe(1);
    expect(isVisualLookalike("plankway", "planyway")).toBe(true);
    expect(isVisualLookalike("tailband", "tailwind")).toBe(true);
    expect(isVisualLookalike("rollpin", "stempost")).toBe(false);
    expect(isVisualLookalike("rollpin", "rollpin")).toBe(false);
  });
});

describe("status classification, RDAP URLs, and screen outcome", () => {
  test("classifies HTTP statuses without conflating 429 with taken", () => {
    expect(classifyStatusFromHttp(404)).toBe("free");
    expect(classifyStatusFromHttp(200)).toBe("taken");
    expect(classifyStatusFromHttp(429)).toBe("rate-limited");
    expect(classifyStatusFromHttp(500)).toBe("unknown");
  });

  test("builds RDAP URLs for typed TLDs", () => {
    expect(
      rdapUrlForDomain({ name: mustCandidateName("rollpin"), tld: "dev" }),
    ).toBe("https://pubapi.registry.google/rdap/domain/rollpin.dev");
    expect(
      rdapUrlForDomain({ name: mustCandidateName("rollpin"), tld: "com" }),
    ).toBe("https://rdap.verisign.com/com/v1/domain/rollpin.com");
  });

  test("separates hard cuts, soft triage, needs-recheck, and clean survivors", () => {
    const fixedNowMs = makeEpochMilliseconds(
      Date.parse("2026-10-01T00:00:00Z"),
    );

    expect(
      evaluateScreenOutcome({
        pathCollision: false,
        manCollision: false,
        brewCollision: false,
        primaryRegistry: "free",
        similarNameHits: [],
        similarNameStatus: "skipped",
        githubAccount: "rate-limited",
        githubExactRepos: [],
        githubRepoSearchStatus: "skipped",
        secondaryRegistries: {},
        rdapDomains: [],
        nowMs: fixedNowMs,
      }),
    ).toEqual({
      outcome: "needs-recheck",
      cutReasons: [],
      triageReasons: [],
    });

    expect(
      evaluateScreenOutcome({
        pathCollision: false,
        manCollision: false,
        brewCollision: false,
        primaryRegistry: "free",
        similarNameHits: ["roll-pin"],
        similarNameStatus: "taken",
        githubAccount: "free",
        githubExactRepos: [],
        githubRepoSearchStatus: "free",
        secondaryRegistries: { pypi: "free", crates: "free" },
        rdapDomains: [],
        nowMs: fixedNowMs,
      }),
    ).toEqual({
      outcome: "cut",
      cutReasons: ["npm-similar-name"],
      triageReasons: [],
    });

    expect(
      evaluateScreenOutcome({
        pathCollision: false,
        manCollision: false,
        brewCollision: false,
        primaryRegistry: "free",
        similarNameHits: [],
        similarNameStatus: "free",
        githubAccount: "free",
        githubExactRepos: [
          {
            fullName: "old/archived",
            stars: 4,
            language: "Python",
            pushedAt: "2026-08-01T00:00:00Z",
            archived: true,
            description: "Archived",
          },
        ],
        githubRepoSearchStatus: "taken",
        secondaryRegistries: { pypi: "taken", crates: "free" },
        rdapDomains: [],
        nowMs: fixedNowMs,
      }),
    ).toEqual({
      outcome: "triage",
      cutReasons: [],
      triageReasons: ["github-inactive-repo", "secondary-pypi"],
    });

    expect(
      evaluateScreenOutcome({
        pathCollision: false,
        manCollision: false,
        brewCollision: false,
        primaryRegistry: "free",
        similarNameHits: [],
        similarNameStatus: "free",
        githubAccount: "free",
        githubExactRepos: [
          {
            fullName: "dormant/stale",
            stars: 0,
            language: "TypeScript",
            pushedAt: "2021-01-01T00:00:00Z",
            archived: false,
            description: "Stale 0-star",
          },
        ],
        githubRepoSearchStatus: "taken",
        secondaryRegistries: { pypi: "free", crates: "free" },
        rdapDomains: [],
        nowMs: fixedNowMs,
      }),
    ).toEqual({
      outcome: "triage",
      cutReasons: [],
      triageReasons: ["github-inactive-repo"],
    });

    expect(
      evaluateScreenOutcome({
        pathCollision: false,
        manCollision: false,
        brewCollision: false,
        primaryRegistry: "free",
        similarNameHits: [],
        similarNameStatus: "free",
        githubAccount: "free",
        githubExactRepos: [
          {
            fullName: "active/recent",
            stars: 0,
            language: "TypeScript",
            pushedAt: "2026-07-01T00:00:00Z",
            archived: false,
            description: "Recent 0-star",
          },
        ],
        githubRepoSearchStatus: "taken",
        secondaryRegistries: { pypi: "free", crates: "free" },
        rdapDomains: [],
        nowMs: fixedNowMs,
      }),
    ).toEqual({
      outcome: "cut",
      cutReasons: ["github-exact-repo"],
      triageReasons: [],
    });

    expect(
      evaluateScreenOutcome({
        pathCollision: false,
        manCollision: false,
        brewCollision: false,
        primaryRegistry: "free",
        similarNameHits: [],
        similarNameStatus: "free",
        githubAccount: "free",
        githubExactRepos: [],
        githubRepoSearchStatus: "free",
        secondaryRegistries: { pypi: "unknown", crates: "free" },
        rdapDomains: [],
        nowMs: fixedNowMs,
      }),
    ).toEqual({
      outcome: "needs-recheck",
      cutReasons: [],
      triageReasons: [],
    });

    expect(
      evaluateScreenOutcome({
        pathCollision: false,
        manCollision: false,
        brewCollision: false,
        primaryRegistry: "free",
        similarNameHits: [],
        similarNameStatus: "free",
        githubAccount: "free",
        githubExactRepos: [],
        githubRepoSearchStatus: "free",
        secondaryRegistries: { pypi: "rate-limited", crates: "free" },
        rdapDomains: [],
        nowMs: fixedNowMs,
      }),
    ).toEqual({
      outcome: "needs-recheck",
      cutReasons: [],
      triageReasons: [],
    });
  });
});
