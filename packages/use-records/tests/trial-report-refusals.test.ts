import { describe, expect, test } from "bun:test";
import { parseEvalResult } from "../src/eval-result.ts";
import { calendarDate } from "../src/recording-switch.ts";
import { buildTrialReport } from "../src/trial-report.ts";

const commitA = "a".repeat(40);
const commitB = "b".repeat(40);

function mustParseResult(payload: Record<string, unknown>) {
  const parsed = parseEvalResult(JSON.stringify(payload));
  if (!parsed.ok) throw new Error(`Invalid result fixture: ${parsed.problem}`);
  return parsed.value;
}

function mustDate(value: string) {
  const parsed = calendarDate(value);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

function makeTrialBatch(
  arm:
    | { readonly kind: "old" | "new"; readonly commit: string }
    | { readonly kind: "no-skill" },
  passed: number,
  total: number,
  options: { readonly model?: string } = {},
) {
  const results = [];
  for (let index = 0; index < total; index += 1) {
    results.push(
      mustParseResult({
        format: 1,
        time: `2026-12-20T01:00:${String(index).padStart(2, "0")}.000Z`,
        arm,
        pins: {
          model: options.model ?? "neon-medium",
          harness: "neon-run",
          turnLimit: 12,
        },
        passed: index < passed,
        checks: [{ name: "check", exitCode: index < passed ? 0 : 1 }],
      }),
    );
  }
  return results;
}

describe("buildTrialReport refusals", () => {
  test("refuses mixed pins in pack results", () => {
    const built = buildTrialReport({
      from: mustDate("2026-12-05"),
      until: mustDate("2026-12-19"),
      records: [],
      cases: [
        {
          caseId: "bun-design--decide.spawn-explicitly--not-reached",
          signature: "bun-design:decide.spawn-explicitly:not-reached",
          skill: "bun-design",
          rule: "decide.spawn-explicitly",
          trials: [
            ...makeTrialBatch({ kind: "old", commit: commitA }, 0, 5, {
              model: "m1",
            }),
            ...makeTrialBatch({ kind: "new", commit: commitB }, 5, 5, {
              model: "m2",
            }),
          ],
          siblingTrials: [],
        },
      ],
      changedRules: new Set(),
    });
    expect(built.ok).toBe(false);
    if (!built.ok) expect(built.kind).toBe("mixed-pins");
  });

  test("refuses non-new sibling trials (old and no-skill) before judging", () => {
    for (const badArm of [
      { kind: "old", commit: commitA },
      { kind: "no-skill" },
    ] as const) {
      const built = buildTrialReport({
        from: mustDate("2026-12-05"),
        until: mustDate("2026-12-19"),
        records: [],
        cases: [
          {
            caseId: "bun-design--decide.spawn-explicitly--not-reached",
            signature: "bun-design:decide.spawn-explicitly:not-reached",
            skill: "bun-design",
            rule: "decide.spawn-explicitly",
            trials: [
              ...makeTrialBatch({ kind: "old", commit: commitA }, 0, 5),
              ...makeTrialBatch({ kind: "new", commit: commitB }, 5, 5),
              ...makeTrialBatch({ kind: "no-skill" }, 0, 5),
            ],
            siblingTrials: [
              ...makeTrialBatch({ kind: "new", commit: commitB }, 5, 5),
              ...makeTrialBatch(badArm, 1, 1),
            ],
          },
        ],
        changedRules: new Set(),
      });
      expect(built.ok).toBe(false);
      if (!built.ok) {
        expect(built.kind).toBe("invalid-sibling-arm");
        if (built.kind === "invalid-sibling-arm") {
          expect(built.arm).toBe(badArm.kind);
        }
      }
    }
  });

  test("preserves the offending regression caseId when another case of the same skill has excess new-arm trials", () => {
    const built = buildTrialReport({
      from: mustDate("2026-12-05"),
      until: mustDate("2026-12-19"),
      records: [],
      cases: [
        {
          caseId: "bun-design--decide.spawn-explicitly--not-reached",
          signature: "bun-design:decide.spawn-explicitly:not-reached",
          skill: "bun-design",
          rule: "decide.spawn-explicitly",
          trials: [
            ...makeTrialBatch({ kind: "old", commit: commitA }, 0, 5),
            ...makeTrialBatch({ kind: "new", commit: commitB }, 5, 5),
            ...makeTrialBatch({ kind: "no-skill" }, 0, 5),
          ],
          siblingTrials: makeTrialBatch({ kind: "new", commit: commitB }, 5, 5),
        },
        {
          caseId: "bun-design--decide.isolate-env-and-entry--not-reached",
          signature: "bun-design:decide.isolate-env-and-entry:not-reached",
          skill: "bun-design",
          rule: "decide.isolate-env-and-entry",
          trials: [
            ...makeTrialBatch({ kind: "old", commit: commitA }, 0, 5),
            ...makeTrialBatch({ kind: "new", commit: commitB }, 6, 6),
            ...makeTrialBatch({ kind: "no-skill" }, 0, 5),
          ],
          siblingTrials: makeTrialBatch({ kind: "new", commit: commitB }, 5, 5),
        },
      ],
      changedRules: new Set(),
    });
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.kind).toBe("excess-trials");
      if (built.kind === "excess-trials") {
        expect(built.arm).toBe("regression");
        expect(built.count).toBe(6);
        expect(built.caseId).toBe(
          "bun-design--decide.isolate-env-and-entry--not-reached",
        );
      }
    }
  });
});
