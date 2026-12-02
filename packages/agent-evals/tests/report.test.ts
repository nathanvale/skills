import { expect, test } from "bun:test";
import { comparisonProblems, formatComparison } from "../src/compare.ts";
import { refSlug, shaFromLsRemote } from "../src/refs.ts";
import { formatTable } from "../src/table.ts";
import { attemptRow, runOf } from "./support/outcomes.ts";

const beforeSha = "1b6a7a775344beece6f37536ce155863774df8ba";

test("the table shows each attempt, an after-only row and the totals", () => {
  const table = formatTable(
    runOf({}, [
      attemptRow({ attempt: 1 }),
      attemptRow({
        attempt: 2,
        status: "failed",
        passed: false,
        failureCause: "check 1 of 2 failed with exit 1: test -f a.txt",
      }),
      attemptRow({
        name: "turbo-only",
        status: "notApplicable",
        passed: false,
      }),
    ]),
  );
  expect(table).toContain("two-checks  1    pass");
  expect(table).toContain("two-checks  2    FAIL");
  expect(table).toContain("turbo-only  1    n/a (after only)");
  expect(table).toContain("passed 1 of 2 (1 n/a)");
  expect(table).toContain(
    "two-checks #2: check 1 of 2 failed with exit 1: test -f a.txt",
  );
});

test("the comparison shows a pass flip, signed mean deltas and each attempt", () => {
  const before = runOf({ ref: "snapshot/pre", commit: beforeSha }, [
    attemptRow({ attempt: 1, passed: false, status: "failed", turns: 20 }),
    attemptRow({ attempt: 2, turns: 16, costUsd: 3 }),
  ]);
  const after = runOf({}, [
    attemptRow({ attempt: 1, turns: 12 }),
    attemptRow({ attempt: 2, turns: 10, costUsd: 1 }),
  ]);
  const text = formatComparison(before, after);
  expect(text).toContain("before: ref snapshot/pre  commit 1b6a7a7");
  expect(text).toContain("1/2 → 2/2");
  expect(text).toContain("18.0 → 11.0 (-7.0)");
  expect(text).toContain("$2.00 → $1.00 (-$1.00)");
  expect(text).toContain("two-checks before: #1 fail 20t");
  expect(text).toContain("two-checks after:  #1 pass 12t");
});

test("a task inapplicable before shows as after only", () => {
  const before = runOf({ commit: beforeSha }, [
    attemptRow({ status: "notApplicable", passed: false }),
  ]);
  const after = runOf({}, [attemptRow({})]);
  expect(formatComparison(before, after)).toContain("after only 1/1");
});

test("the totals count only tasks scored on both sides and name the rest", () => {
  const before = runOf({ commit: beforeSha }, [
    attemptRow({ attempt: 1, costUsd: 2, agentSeconds: 60 }),
    attemptRow({ name: "turbo-only", status: "notApplicable", passed: false }),
  ]);
  const after = runOf({}, [
    attemptRow({ attempt: 1, costUsd: 1, agentSeconds: 30 }),
    attemptRow({ name: "turbo-only", costUsd: 50, agentSeconds: 900 }),
  ]);
  const text = formatComparison(before, after);
  expect(text).toContain(
    "shared tasks (1): passed 1/1 → 1/1   cost $2.00 → $1.00 (-$1.00)   agent time 1m00s → 30s (-30s)",
  );
  expect(text).toContain("not in totals (one side only): turbo-only");
});

test("runs with different models or different max turns for a task are refused", () => {
  const before = runOf({ model: "claude-opus-5-5" }, [
    attemptRow({ maxTurns: 10 }),
  ]);
  const after = runOf({}, [attemptRow({ maxTurns: 20 })]);
  expect(comparisonProblems(before, after)).toEqual([
    "the runs used different models (before claude-opus-5-5, after claude-sonnet-5-5), so their turns, tokens and cost are not comparable",
    "task two-checks ran with max turns 10 before and 20 after, so its pass rate and turns are not comparable",
  ]);
  expect(() => formatComparison(before, after)).toThrow("Refusing to compare");
});

test("ls-remote output resolves a peeled tag, a branch, and misses an unknown ref", () => {
  const listing = [
    `ad9d3df70df4f7cfd31a4c2660c0a85db9e5f5ca\trefs/heads/main`,
    `9999999999999999999999999999999999999999\trefs/tags/snapshot/pre`,
    `${beforeSha}\trefs/tags/snapshot/pre^{}`,
  ].join("\n");
  expect(shaFromLsRemote(listing, "snapshot/pre")).toBe(beforeSha);
  expect(shaFromLsRemote(listing, "main")).toBe(
    "ad9d3df70df4f7cfd31a4c2660c0a85db9e5f5ca",
  );
  expect(shaFromLsRemote(listing, "nope")).toBeNull();
  expect(refSlug("snapshot/pre", beforeSha)).toBe("snapshot-pre");
  expect(refSlug("ad9d3df", "ad9d3df70df4f7cfd31a4c2660c0a85db9e5f5ca")).toBe(
    "ad9d3df",
  );
});
