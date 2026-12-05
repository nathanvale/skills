import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  cleanBuildRecord,
  fixFindingRecord,
  reviewFindingRecord,
  shas,
} from "./support/december-escapes.ts";
import { inState, plant } from "./support/records.ts";
import { runList } from "./support/retro-output.ts";

setDefaultTimeout(60_000);

describe("skills-retro pattern count invariants", () => {
  test("across random record sets, pattern count never changes when adding clean records or duplicating a finding across both sources", () => {
    let seed = 20261205;
    const nextInt = (max: number): number => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed % max;
    };
    const rules = [
      "decide.own-data",
      "decide.cases-from-spec",
      "row.races",
      "check.silent-zero",
    ] as const;
    const gaps = ["not-reached", "unclear", "wrong-rule"] as const;
    const commitPool = [
      "1".repeat(40),
      "2".repeat(40),
      "3".repeat(40),
      "4".repeat(40),
      "unknown",
    ] as const;

    for (let trial = 0; trial < 10; trial += 1) {
      const baseFiles: Record<string, string> = {};
      const duplicateSources: Record<string, string> = {};
      const findingCount = 2 + nextInt(5);

      for (let i = 0; i < findingCount; i += 1) {
        const rule = rules[nextInt(rules.length)] ?? "row.races";
        const gap = gaps[nextInt(gaps.length)] ?? "not-reached";
        const introducedBy =
          commitPool[nextInt(commitPool.length)] ?? "unknown";
        const file = `src/mod-${String(i)}.ts`;
        const line = 10 + i;
        const asReview = nextInt(2) === 0;
        const time = `2026-12-05T10:0${String(i)}:00.000Z`;
        const review = reviewFindingRecord({
          skill: "test-design",
          session: `rev-${String(i)}`,
          rule,
          gap,
          why: `Finding ${String(i)}.`,
          file,
          line,
          introducedBy,
          time,
        });
        const fix = fixFindingRecord({
          skill: "test-design",
          session: `fix-${String(i)}`,
          rule,
          gap,
          why: `Finding ${String(i)}.`,
          file,
          line,
          introducedBy,
          fixedIn: shas.fixDone1,
          finding: `https://example.test/example/ledger/pull/99#${String(i)}`,
          expected: "Expected.",
          actual: "Actual.",
          time,
        });
        baseFiles[`f-${String(i)}.json`] = asReview ? review : fix;
        duplicateSources[`dup-${String(i)}.json`] = asReview ? fix : review;
      }

      inState((state) => {
        plant(state, "test-design", baseFiles);
        const baseline = runList(state);
        expect(baseline.exitCode).toBe(0);

        const extraClean: Record<string, string> = {};
        for (let c = 0; c < 3; c += 1) {
          extraClean[`clean-${String(c)}.json`] = cleanBuildRecord({
            skill: "test-design",
            session: `clean-sess-${String(trial)}-${String(c)}`,
            commits: [shas.clean1],
            rulesUsed: [rules[nextInt(rules.length)] ?? "row.races"],
            time: `2026-12-05T11:0${String(c)}:00.000Z`,
          });
        }
        plant(state, "test-design", extraClean);
        const withClean = runList(state);
        expect(withClean.exitCode).toBe(0);
        expect(withClean.data.patterns.length).toBe(
          baseline.data.patterns.length,
        );

        plant(state, "test-design", duplicateSources);
        const withDupes = runList(state);
        expect(withDupes.exitCode).toBe(0);
        expect(withDupes.data.patterns.length).toBe(
          baseline.data.patterns.length,
        );
      });
    }
  });
});
