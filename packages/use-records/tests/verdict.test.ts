import { describe, expect, test } from "bun:test";
import { turnLimit } from "../src/eval-case.ts";
import type { VerdictResult } from "../src/index.ts";
import { verdict } from "../src/index.ts";

function makePins(model = "neon-medium", harness = "neon-run", limit = 12) {
  const parsed = turnLimit(limit);
  if (!parsed.ok) throw new Error(parsed.reason);
  return { model, harness, turnLimit: parsed.value };
}

function makeTrials(
  passed: number,
  total: number,
  pins = makePins(),
): readonly {
  readonly passed: boolean;
  readonly pins: ReturnType<typeof makePins>;
}[] {
  const result = [];
  for (let index = 0; index < total; index += 1) {
    result.push({ passed: index < passed, pins });
  }
  return result;
}

describe("verdict", () => {
  test("returns unchecked when a case has no trials", () => {
    const result: VerdictResult = verdict({
      oldTrials: [],
      newTrials: [],
      noSkillTrials: [],
      siblingNewTrials: [],
      otherCasesAtNewCommit: [],
    });
    expect(result).toEqual({ ok: true, verdict: { kind: "unchecked" } });
  });

  test("refuses mixed pins across model, harness, turnLimit, sibling or regression cases before any verdict", () => {
    const basePins = makePins("neon-medium", "neon-run", 12);
    const diffModel = makePins("neon-high", "neon-run", 12);
    const diffHarness = makePins("neon-medium", "neon-run-v2", 12);
    const diffTurns = makePins("neon-medium", "neon-run", 20);

    const mixedModel = verdict({
      oldTrials: makeTrials(0, 5, basePins),
      newTrials: makeTrials(5, 5, diffModel),
      noSkillTrials: makeTrials(5, 5, basePins),
      siblingNewTrials: makeTrials(5, 5, basePins),
      otherCasesAtNewCommit: [],
    });
    expect(mixedModel.ok).toBe(false);
    if (!mixedModel.ok) {
      expect(mixedModel.kind).toBe("mixed-pins");
      expect(mixedModel.observedPins.length).toBe(2);
    }

    const mixedHarness = verdict({
      oldTrials: makeTrials(0, 5, basePins),
      newTrials: makeTrials(5, 5, basePins),
      noSkillTrials: [],
      siblingNewTrials: makeTrials(5, 5, diffHarness),
      otherCasesAtNewCommit: [],
    });
    expect(mixedHarness.ok).toBe(false);

    const mixedRegression = verdict({
      oldTrials: makeTrials(0, 5, basePins),
      newTrials: makeTrials(5, 5, basePins),
      noSkillTrials: [],
      siblingNewTrials: makeTrials(5, 5, basePins),
      otherCasesAtNewCommit: [
        { caseId: "other-case", trials: makeTrials(5, 5, diffTurns) },
      ],
    });
    expect(mixedRegression.ok).toBe(false);
  });

  test("classifies no-skill 5 of 5 as redundant and gives it precedence over false-alarm", () => {
    const result = verdict({
      oldTrials: makeTrials(5, 5),
      newTrials: makeTrials(5, 5),
      noSkillTrials: makeTrials(5, 5),
      siblingNewTrials: makeTrials(5, 5),
      otherCasesAtNewCommit: [],
    });
    expect(result).toEqual({
      ok: true,
      verdict: {
        kind: "redundant",
        k: 5,
        noSkill: { passed: 5, total: 5 },
        message: "redundant: the model already applies this rule",
      },
    });
  });

  test("does not classify no-skill 4 of 5 as redundant", () => {
    const result = verdict({
      oldTrials: makeTrials(1, 5),
      newTrials: makeTrials(5, 5),
      noSkillTrials: makeTrials(4, 5),
      siblingNewTrials: makeTrials(5, 5),
      otherCasesAtNewCommit: [],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.verdict.kind).toBe("fixed");
  });

  test("classifies old >= 4 of 5 as false-alarm and 3 of 5 as not a false-alarm", () => {
    const alarm = verdict({
      oldTrials: makeTrials(4, 5),
      newTrials: makeTrials(5, 5),
      noSkillTrials: makeTrials(2, 5),
      siblingNewTrials: makeTrials(5, 5),
      otherCasesAtNewCommit: [],
    });
    expect(alarm).toEqual({
      ok: true,
      verdict: {
        kind: "false-alarm",
        k: 5,
        old: { passed: 4, total: 5 },
      },
    });

    const notAlarm = verdict({
      oldTrials: makeTrials(3, 5),
      newTrials: makeTrials(5, 5),
      noSkillTrials: makeTrials(2, 5),
      siblingNewTrials: makeTrials(5, 5),
      otherCasesAtNewCommit: [],
    });
    expect(notAlarm.ok).toBe(true);
    if (notAlarm.ok) {
      expect(notAlarm.verdict.kind).toBe("unproven");
      if (notAlarm.verdict.kind === "unproven")
        expect(notAlarm.verdict.reason).toBe("old-skill-too-strong");
    }
  });

  test("classifies fixed when old <= 1/5, new 5/5, sibling 5/5 and all other skill cases pass 5/5", () => {
    const result = verdict({
      oldTrials: makeTrials(1, 5),
      newTrials: makeTrials(5, 5),
      noSkillTrials: makeTrials(0, 5),
      siblingNewTrials: makeTrials(5, 5),
      otherCasesAtNewCommit: [
        { caseId: "other-a", trials: makeTrials(5, 5) },
        { caseId: "other-b", trials: makeTrials(5, 5) },
      ],
    });
    expect(result).toEqual({
      ok: true,
      verdict: {
        kind: "fixed",
        k: 5,
        old: { passed: 1, total: 5 },
        new: { passed: 5, total: 5 },
        sibling: { passed: 5, total: 5 },
      },
    });
  });

  test("returns unproven for 4/5 new, 4/5 sibling, incomplete 0/1 old, green-only new, missing regression or failing regression", () => {
    const fourOfFiveNew = verdict({
      oldTrials: makeTrials(0, 5),
      newTrials: makeTrials(4, 5),
      noSkillTrials: [],
      siblingNewTrials: makeTrials(5, 5),
      otherCasesAtNewCommit: [],
    });
    expect(
      fourOfFiveNew.ok &&
        fourOfFiveNew.verdict.kind === "unproven" &&
        fourOfFiveNew.verdict.reason,
    ).toBe("new-skill-failed");

    const fourOfFiveSibling = verdict({
      oldTrials: makeTrials(0, 5),
      newTrials: makeTrials(5, 5),
      noSkillTrials: [],
      siblingNewTrials: makeTrials(4, 5),
      otherCasesAtNewCommit: [],
    });
    expect(
      fourOfFiveSibling.ok &&
        fourOfFiveSibling.verdict.kind === "unproven" &&
        fourOfFiveSibling.verdict.reason,
    ).toBe("sibling-failed");

    const incompleteOld = verdict({
      oldTrials: makeTrials(0, 1),
      newTrials: makeTrials(5, 5),
      noSkillTrials: [],
      siblingNewTrials: makeTrials(5, 5),
      otherCasesAtNewCommit: [],
    });
    expect(
      incompleteOld.ok &&
        incompleteOld.verdict.kind === "unproven" &&
        incompleteOld.verdict.reason,
    ).toBe("insufficient-trials");

    const greenNewOnly = verdict({
      oldTrials: [],
      newTrials: makeTrials(5, 5),
      noSkillTrials: [],
      siblingNewTrials: [],
      otherCasesAtNewCommit: [],
    });
    expect(
      greenNewOnly.ok &&
        greenNewOnly.verdict.kind === "unproven" &&
        greenNewOnly.verdict.reason,
    ).toBe("insufficient-trials");

    const missingRegression = verdict({
      oldTrials: makeTrials(0, 5),
      newTrials: makeTrials(5, 5),
      noSkillTrials: [],
      siblingNewTrials: makeTrials(5, 5),
      otherCasesAtNewCommit: [{ caseId: "other-missing", trials: [] }],
    });
    expect(
      missingRegression.ok &&
        missingRegression.verdict.kind === "unproven" &&
        missingRegression.verdict.reason,
    ).toBe("missing-regression-results");

    const failingRegression = verdict({
      oldTrials: makeTrials(0, 5),
      newTrials: makeTrials(5, 5),
      noSkillTrials: [],
      siblingNewTrials: makeTrials(5, 5),
      otherCasesAtNewCommit: [
        { caseId: "other-regressed", trials: makeTrials(4, 5) },
      ],
    });
    expect(
      failingRegression.ok &&
        failingRegression.verdict.kind === "unproven" &&
        failingRegression.verdict.reason,
    ).toBe("regression-failed");
  });

  test("enforces exact precedence across the full 5-trial outcome grid", () => {
    const expectedKind = (
      noSkill: number,
      old: number,
      newPassed: number,
      siblingPassed: number,
    ): "redundant" | "false-alarm" | "fixed" | "unproven" => {
      if (noSkill === 5) return "redundant";
      if (old >= 4) return "false-alarm";
      if (old <= 1 && newPassed === 5 && siblingPassed === 5) return "fixed";
      return "unproven";
    };
    const cases: readonly (readonly [number, number, number, number])[] = [
      ...[0, 1, 2, 3, 4, 5].flatMap((noSkill) =>
        [0, 1, 2, 3, 4, 5].flatMap((old) =>
          [4, 5].flatMap((newPassed) =>
            [4, 5].map(
              (siblingPassed) =>
                [noSkill, old, newPassed, siblingPassed] as const,
            ),
          ),
        ),
      ),
    ];
    for (const [noSkill, old, newPassed, siblingPassed] of cases) {
      const result = verdict({
        oldTrials: makeTrials(old, 5),
        newTrials: makeTrials(newPassed, 5),
        noSkillTrials: makeTrials(noSkill, 5),
        siblingNewTrials: makeTrials(siblingPassed, 5),
        otherCasesAtNewCommit: [],
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.verdict.kind).toBe(
          expectedKind(noSkill, old, newPassed, siblingPassed),
        );
      }
    }
  });
});
