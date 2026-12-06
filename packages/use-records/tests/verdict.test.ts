import { describe, expect, test } from "bun:test";
import { turnLimit } from "../src/eval-case.ts";
import type { VerdictResult } from "../src/index.ts";
import { verdict } from "../src/index.ts";
import { sha } from "../src/use-record-types.ts";

function makeSha(char: string) {
  const parsed = sha(char.repeat(40));
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

const commitOldA = makeSha("a");
const commitOldB = makeSha("b");
const commitNewA = makeSha("c");
const commitNewB = makeSha("d");

function makePins(model = "neon-medium", harness = "neon-run", limit = 12) {
  const parsed = turnLimit(limit);
  if (!parsed.ok) throw new Error(parsed.reason);
  return { model, harness, turnLimit: parsed.value };
}

function makeSkillTrials(
  passed: number,
  total: number,
  commit = commitOldA,
  pins = makePins(),
) {
  return Array.from({ length: total }, (_, index) => ({
    passed: index < passed,
    pins,
    commit,
  }));
}

function makeNoSkillTrials(passed: number, total: number, pins = makePins()) {
  return Array.from({ length: total }, (_, index) => ({
    passed: index < passed,
    pins,
  }));
}

function fixedBaseline() {
  return {
    oldTrials: makeSkillTrials(1, 5, commitOldA),
    newTrials: makeSkillTrials(5, 5, commitNewA),
    noSkillTrials: makeNoSkillTrials(0, 5),
    siblingNewTrials: makeSkillTrials(5, 5, commitNewA),
    otherCasesAtNewCommit: [
      { caseId: "other-a", trials: makeSkillTrials(5, 5, commitNewA) },
    ],
  };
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

  test("refuses each pin field (model, harness, turnLimit) broken alone across every arm", () => {
    const base = makePins("neon-medium", "neon-run", 12);
    const pinVariants = [
      ["model", makePins("neon-high", "neon-run", 12)],
      ["harness", makePins("neon-medium", "neon-run-v2", 12)],
      ["turnLimit", makePins("neon-medium", "neon-run", 20)],
    ] as const;

    for (const [, otherPins] of pinVariants) {
      const arms = [
        {
          ...fixedBaseline(),
          oldTrials: makeSkillTrials(1, 5, commitOldA, otherPins),
        },
        {
          ...fixedBaseline(),
          newTrials: makeSkillTrials(5, 5, commitNewA, otherPins),
        },
        {
          ...fixedBaseline(),
          noSkillTrials: makeNoSkillTrials(0, 5, otherPins),
        },
        {
          ...fixedBaseline(),
          siblingNewTrials: makeSkillTrials(5, 5, commitNewA, otherPins),
        },
        {
          ...fixedBaseline(),
          otherCasesAtNewCommit: [
            {
              caseId: "other-a",
              trials: makeSkillTrials(5, 5, commitNewA, otherPins),
            },
          ],
        },
      ];
      for (const input of arms) {
        const result = verdict(input);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.kind).toBe("mixed-pins");
          if (result.kind === "mixed-pins") {
            expect(result.observedPins.length).toBe(2);
          }
        }
      }
    }
    expect(base.model).toBe("neon-medium");
  });

  test("refuses mixed commits on old, new, sibling, and regression arms", () => {
    const mixedOld = verdict({
      ...fixedBaseline(),
      oldTrials: [
        ...makeSkillTrials(0, 4, commitOldA),
        ...makeSkillTrials(0, 1, commitOldB),
      ],
    });
    expect(mixedOld).toEqual({
      ok: false,
      kind: "mixed-commits",
      arm: "old",
      observedCommits: [commitOldA.value, commitOldB.value],
    });

    const mixedNew = verdict({
      ...fixedBaseline(),
      newTrials: [
        ...makeSkillTrials(4, 4, commitNewA),
        ...makeSkillTrials(1, 1, commitNewB),
      ],
    });
    expect(mixedNew).toEqual({
      ok: false,
      kind: "mixed-commits",
      arm: "new",
      observedCommits: [commitNewA.value, commitNewB.value],
    });

    const mixedSibling = verdict({
      ...fixedBaseline(),
      siblingNewTrials: makeSkillTrials(5, 5, commitNewB),
    });
    expect(mixedSibling).toEqual({
      ok: false,
      kind: "mixed-commits",
      arm: "new",
      observedCommits: [commitNewA.value, commitNewB.value],
    });

    const mixedRegression = verdict({
      ...fixedBaseline(),
      otherCasesAtNewCommit: [
        { caseId: "other-a", trials: makeSkillTrials(5, 5, commitNewB) },
      ],
    });
    expect(mixedRegression).toEqual({
      ok: false,
      kind: "mixed-commits",
      arm: "new",
      observedCommits: [commitNewA.value, commitNewB.value],
    });
  });

  test("refuses more than 5 trials on any arm", () => {
    const cases = [
      [
        "old",
        { ...fixedBaseline(), oldTrials: makeSkillTrials(0, 6, commitOldA) },
      ],
      [
        "new",
        { ...fixedBaseline(), newTrials: makeSkillTrials(6, 6, commitNewA) },
      ],
      [
        "no-skill",
        { ...fixedBaseline(), noSkillTrials: makeNoSkillTrials(5, 6) },
      ],
      [
        "sibling",
        {
          ...fixedBaseline(),
          siblingNewTrials: makeSkillTrials(6, 6, commitNewA),
        },
      ],
      [
        "regression",
        {
          ...fixedBaseline(),
          otherCasesAtNewCommit: [
            { caseId: "other-a", trials: makeSkillTrials(6, 6, commitNewA) },
          ],
        },
      ],
    ] as const;

    for (const [arm, input] of cases) {
      const result = verdict(input);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.kind).toBe("excess-trials");
        if (result.kind === "excess-trials") {
          expect(result.arm).toBe(arm);
          expect(result.count).toBe(6);
        }
      }
    }
  });

  test("enforces precedence pairs: mixed-pins > mixed-commits > excess-trials > redundant > false-alarm > fixed", () => {
    const pinsRedundant = verdict({
      oldTrials: makeSkillTrials(5, 5, commitOldA, makePins("m1")),
      newTrials: makeSkillTrials(5, 5, commitNewA, makePins("m2")),
      noSkillTrials: makeNoSkillTrials(5, 5, makePins("m1")),
      siblingNewTrials: makeSkillTrials(5, 5, commitNewA, makePins("m1")),
      otherCasesAtNewCommit: [],
    });
    expect(pinsRedundant.ok).toBe(false);
    if (!pinsRedundant.ok) expect(pinsRedundant.kind).toBe("mixed-pins");

    const commitsOverExcess = verdict({
      oldTrials: [
        ...makeSkillTrials(0, 5, commitOldA),
        ...makeSkillTrials(0, 1, commitOldB),
      ],
      newTrials: makeSkillTrials(5, 5, commitNewA),
      noSkillTrials: makeNoSkillTrials(5, 5),
      siblingNewTrials: makeSkillTrials(5, 5, commitNewA),
      otherCasesAtNewCommit: [],
    });
    expect(commitsOverExcess.ok).toBe(false);
    if (!commitsOverExcess.ok)
      expect(commitsOverExcess.kind).toBe("mixed-commits");

    const excessOverRedundant = verdict({
      oldTrials: makeSkillTrials(5, 5, commitOldA),
      newTrials: makeSkillTrials(5, 5, commitNewA),
      noSkillTrials: makeNoSkillTrials(5, 6),
      siblingNewTrials: makeSkillTrials(5, 5, commitNewA),
      otherCasesAtNewCommit: [],
    });
    expect(excessOverRedundant.ok).toBe(false);
    if (!excessOverRedundant.ok)
      expect(excessOverRedundant.kind).toBe("excess-trials");

    const redundantOverFalseAlarm = verdict({
      oldTrials: makeSkillTrials(5, 5, commitOldA),
      newTrials: makeSkillTrials(5, 5, commitNewA),
      noSkillTrials: makeNoSkillTrials(5, 5),
      siblingNewTrials: makeSkillTrials(5, 5, commitNewA),
      otherCasesAtNewCommit: [],
    });
    expect(redundantOverFalseAlarm).toEqual({
      ok: true,
      verdict: {
        kind: "redundant",
        k: 5,
        noSkill: { passed: 5, total: 5 },
        message: "redundant: the model already applies this rule",
      },
    });

    const falseAlarmOverFixed = verdict({
      oldTrials: makeSkillTrials(4, 5, commitOldA),
      newTrials: makeSkillTrials(5, 5, commitNewA),
      noSkillTrials: makeNoSkillTrials(4, 5),
      siblingNewTrials: makeSkillTrials(5, 5, commitNewA),
      otherCasesAtNewCommit: [],
    });
    expect(falseAlarmOverFixed).toEqual({
      ok: true,
      verdict: {
        kind: "false-alarm",
        k: 5,
        old: { passed: 4, total: 5 },
      },
    });
  });

  test("MC/DC table: breaks each fixed condition alone", () => {
    expect(verdict(fixedBaseline())).toEqual({
      ok: true,
      verdict: {
        kind: "fixed",
        k: 5,
        old: { passed: 1, total: 5 },
        new: { passed: 5, total: 5 },
        sibling: { passed: 5, total: 5 },
      },
    });

    const brokenTable = [
      [
        "old 2/5 (above 1/5 bound)",
        { ...fixedBaseline(), oldTrials: makeSkillTrials(2, 5, commitOldA) },
        "old-skill-too-strong",
      ],
      [
        "old 3/5 (not false-alarm, still unproven)",
        { ...fixedBaseline(), oldTrials: makeSkillTrials(3, 5, commitOldA) },
        "old-skill-too-strong",
      ],
      [
        "old 0/1 incomplete",
        { ...fixedBaseline(), oldTrials: makeSkillTrials(0, 1, commitOldA) },
        "insufficient-trials",
      ],
      [
        "new 4/5",
        { ...fixedBaseline(), newTrials: makeSkillTrials(4, 5, commitNewA) },
        "new-skill-failed",
      ],
      [
        "sibling 4/5",
        {
          ...fixedBaseline(),
          siblingNewTrials: makeSkillTrials(4, 5, commitNewA),
        },
        "sibling-failed",
      ],
      [
        "sibling 0/0 missing",
        { ...fixedBaseline(), siblingNewTrials: [] },
        "insufficient-trials",
      ],
      [
        "no-skill 0/0 missing",
        { ...fixedBaseline(), noSkillTrials: [] },
        "insufficient-trials",
      ],
      [
        "no-skill 4/4 incomplete",
        { ...fixedBaseline(), noSkillTrials: makeNoSkillTrials(4, 4) },
        "insufficient-trials",
      ],
      [
        "green new only",
        {
          oldTrials: [],
          newTrials: makeSkillTrials(5, 5, commitNewA),
          noSkillTrials: [],
          siblingNewTrials: [],
          otherCasesAtNewCommit: [],
        },
        "insufficient-trials",
      ],
      [
        "other case 0/0 missing",
        {
          ...fixedBaseline(),
          otherCasesAtNewCommit: [{ caseId: "other-missing", trials: [] }],
        },
        "missing-regression-results",
      ],
      [
        "other case 4/4 incomplete",
        {
          ...fixedBaseline(),
          otherCasesAtNewCommit: [
            {
              caseId: "other-partial",
              trials: makeSkillTrials(4, 4, commitNewA),
            },
          ],
        },
        "missing-regression-results",
      ],
      [
        "other case 4/5 failed",
        {
          ...fixedBaseline(),
          otherCasesAtNewCommit: [
            {
              caseId: "other-regressed",
              trials: makeSkillTrials(4, 5, commitNewA),
            },
          ],
        },
        "regression-failed",
      ],
    ] as const;

    for (const [, input, expectedReason] of brokenTable) {
      const result = verdict(input);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.verdict.kind).toBe("unproven");
        if (result.verdict.kind === "unproven") {
          expect(result.verdict.reason).toBe(expectedReason);
        }
      }
    }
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
        oldTrials: makeSkillTrials(old, 5, commitOldA),
        newTrials: makeSkillTrials(newPassed, 5, commitNewA),
        noSkillTrials: makeNoSkillTrials(noSkill, 5),
        siblingNewTrials: makeSkillTrials(siblingPassed, 5, commitNewA),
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
