import { describe, expect, test } from "bun:test";
import { parseEvalResult } from "../src/eval-result.ts";
import type { ReadRecord } from "../src/patterns-join.ts";
import { calendarDate } from "../src/recording-switch.ts";
import {
  buildTrialReport,
  formatTrialReportMessage,
} from "../src/trial-report.ts";
import { parseUseRecord } from "../src/use-record.ts";

const commitA = "a".repeat(40);
const commitB = "b".repeat(40);
const commitC = "c".repeat(40);

function mustParseRecord(
  name: string,
  payload: Record<string, unknown>,
): ReadRecord {
  const parsed = parseUseRecord(JSON.stringify(payload));
  if (!parsed.ok) throw new Error(`Invalid fixture ${name}: ${parsed.problem}`);
  return { name, record: parsed.value };
}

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
  options: { readonly model?: string; readonly costUsd?: number } = {},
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
        ...(options.costUsd === undefined ? {} : { costUsd: options.costUsd }),
      }),
    );
  }
  return results;
}

const repoKnown = { kind: "known", id: "nathanvale/skills" } as const;
const knownSession = (id: string) => ({ kind: "known", id }) as const;

describe("buildTrialReport", () => {
  test("counts escapes, matched escapes, gaps by source, verdicts, cost and excludes clean records", () => {
    const records: ReadRecord[] = [
      mustParseRecord("ts/01-clean-build.json", {
        format: 2,
        kind: "build",
        time: "2026-12-06T01:00:00.000Z",
        session: knownSession("s1"),
        repository: repoKnown,
        skill: "typescript-design",
        mode: "steer",
        taskKind: "feature",
        rulesUsed: ["decide.brand"],
        filesOpened: ["SKILL.md"],
        outcome: { kind: "clean" },
        pushback: "none",
        commits: [commitA],
        note: "clean build",
      }),
      mustParseRecord("ts/02-clean-review.json", {
        format: 2,
        kind: "review",
        time: "2026-12-06T02:00:00.000Z",
        session: knownSession("r1"),
        repository: repoKnown,
        skill: "typescript-design",
        reviewed: commitA,
        cleanRules: ["decide.brand"],
        note: "clean review",
      }),
      mustParseRecord("ts/03-build-gap.json", {
        format: 2,
        kind: "build",
        time: "2026-12-06T03:00:00.000Z",
        session: knownSession("s2"),
        repository: repoKnown,
        skill: "typescript-design",
        mode: "steer",
        taskKind: "feature",
        rulesUsed: ["decide.brand"],
        filesOpened: ["SKILL.md"],
        outcome: {
          kind: "gap",
          gap: { kind: "unclear", rule: "decide.brand" },
        },
        pushback: "none",
        commits: [commitB],
        note: "unclear brand",
      }),
      mustParseRecord("ts/04-review-mode-gap.json", {
        format: 2,
        kind: "build",
        time: "2026-12-06T04:00:00.000Z",
        session: knownSession("s3"),
        repository: repoKnown,
        skill: "typescript-design",
        mode: "review",
        taskKind: "review",
        rulesUsed: ["decide.brand"],
        filesOpened: ["SKILL.md"],
        outcome: {
          kind: "gap",
          gap: { kind: "unclear", rule: "decide.brand" },
        },
        pushback: "none",
        commits: "unknown",
        note: "review mode gap",
      }),
      mustParseRecord("ts/05-review-finding.json", {
        format: 2,
        kind: "finding",
        source: "review",
        priority: "P1",
        time: "2026-12-07T01:00:00.000Z",
        session: knownSession("r2"),
        repository: repoKnown,
        skill: "bun-design",
        rule: "decide.spawn-explicitly",
        gap: "not-reached",
        why: "missed explicit env",
        file: "src/run.ts",
        line: 10,
        introducedBy: commitA,
        note: "review finding",
      }),
      mustParseRecord("ts/06-fix-finding-same.json", {
        format: 2,
        kind: "finding",
        source: "fix",
        priority: "P1",
        time: "2026-12-07T02:00:00.000Z",
        session: knownSession("f1"),
        repository: repoKnown,
        skill: "bun-design",
        rule: "decide.spawn-explicitly",
        gap: "not-reached",
        why: "fixed explicit env",
        file: "src/run.ts",
        line: 10,
        introducedBy: commitA,
        fixedIn: commitB,
        finding: "https://github.com/nathanvale/skills/pull/1#discussion_r1",
        expected: "explicit env",
        actual: "implicit env",
        note: "fix finding",
      }),
      mustParseRecord("none/07-none-escape.json", {
        format: 2,
        kind: "finding",
        source: "fix",
        priority: "P1",
        time: "2026-12-08T01:00:00.000Z",
        session: knownSession("f2"),
        repository: repoKnown,
        skill: "none",
        rule: "none",
        gap: "missing-rule",
        why: "outside design skills",
        file: "src/other.ts",
        line: 5,
        introducedBy: commitC,
        fixedIn: commitB,
        finding: "https://github.com/nathanvale/skills/pull/2#discussion_r2",
        expected: "ok",
        actual: "broken",
        note: "none escape",
      }),
      mustParseRecord("ts/08-outside-window.json", {
        format: 2,
        kind: "finding",
        source: "fix",
        priority: "P1",
        time: "2026-12-19T13:00:00.000Z",
        session: knownSession("f3"),
        repository: repoKnown,
        skill: "none",
        rule: "none",
        gap: "missing-rule",
        why: "2026-12-20 Melbourne time",
        file: "src/late.ts",
        line: 1,
        introducedBy: commitC,
        fixedIn: commitB,
        finding: "https://github.com/nathanvale/skills/pull/3#discussion_r3",
        expected: "ok",
        actual: "late",
        note: "outside window",
      }),
    ];

    const built = buildTrialReport({
      from: mustDate("2026-12-05"),
      until: mustDate("2026-12-19"),
      records,
      cases: [
        {
          caseId: "bun-design--decide.spawn-explicitly--not-reached",
          signature: "bun-design:decide.spawn-explicitly:not-reached",
          skill: "bun-design",
          rule: "decide.spawn-explicitly",
          trials: [
            ...makeTrialBatch({ kind: "old", commit: commitA }, 1, 5, {
              costUsd: 0.1,
            }),
            ...makeTrialBatch({ kind: "new", commit: commitB }, 5, 5, {
              costUsd: 0.1,
            }),
            ...makeTrialBatch({ kind: "no-skill" }, 0, 5, { costUsd: 0.05 }),
          ],
          siblingTrials: makeTrialBatch(
            { kind: "new", commit: commitB },
            5,
            5,
            { costUsd: 0.1 },
          ),
        },
        {
          caseId: "node-design--decide.bound-buffers--unclear",
          signature: "node-design:decide.bound-buffers:unclear",
          skill: "node-design",
          rule: "decide.bound-buffers",
          trials: [
            ...makeTrialBatch({ kind: "old", commit: commitA }, 5, 5),
            ...makeTrialBatch({ kind: "no-skill" }, 5, 5),
          ],
          siblingTrials: [],
        },
        {
          caseId: "codebase-design--check.hide-complexity--unclear",
          signature: "codebase-design:check.hide-complexity:unclear",
          skill: "codebase-design",
          rule: "check.hide-complexity",
          trials: makeTrialBatch({ kind: "new", commit: commitB }, 5, 5),
          siblingTrials: [],
        },
      ],
      changedRules: new Set(["bun-design:decide.spawn-explicitly"]),
    });

    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const report = built.report;
    expect(report.escapes).toBe(2);
    expect(report.matchedEscapes).toBe(1);
    expect(report.gapsBySource).toEqual({
      build: 1,
      review: 2,
      fix: 2,
      reviewFixOverlap: 1,
    });
    expect(report.rulesChanged).toEqual(["bun-design:decide.spawn-explicitly"]);
    expect(report.fixedCases.map((item) => item.caseId)).toEqual([
      "bun-design--decide.spawn-explicitly--not-reached",
    ]);
    expect(report.falseAlarms).toEqual([]);
    expect(report.redundantCases).toEqual([
      {
        caseId: "node-design--decide.bound-buffers--unclear",
        noSkill: { passed: 5, total: 5 },
        message: "redundant: the model already applies this rule",
      },
    ]);
    expect(report.unprovenCases.map((item) => item.caseId)).toEqual([
      "codebase-design--check.hide-complexity--unclear",
    ]);
    expect(report.uncheckedPatterns).toEqual([
      "typescript-design:decide.brand:unclear",
    ]);
    expect(report.totalRuns).toBe(35);
    expect(report.totalCostUsd).toBeCloseTo(1.75, 6);

    const message = formatTrialReportMessage(report);
    expect(message).not.toContain("%");
    expect(message).toContain("k=5");
    expect(message).toContain("35 runs");
    expect(message).toContain("redundant: the model already applies this rule");
    expect(message).toContain("$1.75");
    expect(message).toContain("1 in both review and fix");
  });

  test("positive control: another skill's failing case at the new commit does not block fixed", () => {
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
          caseId: "node-design--decide.bound-buffers--unclear",
          signature: "node-design:decide.bound-buffers:unclear",
          skill: "node-design",
          rule: "decide.bound-buffers",
          trials: [
            ...makeTrialBatch({ kind: "old", commit: commitA }, 0, 5),
            ...makeTrialBatch({ kind: "new", commit: commitB }, 1, 5),
            ...makeTrialBatch({ kind: "no-skill" }, 0, 5),
          ],
          siblingTrials: makeTrialBatch({ kind: "new", commit: commitB }, 1, 5),
        },
      ],
      changedRules: new Set(),
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.report.fixedCases.map((item) => item.caseId)).toEqual([
      "bun-design--decide.spawn-explicitly--not-reached",
    ]);
    expect(built.report.unprovenCases.map((item) => item.caseId)).toEqual([
      "node-design--decide.bound-buffers--unclear",
    ]);
  });

  test("negative control: clean steer build, clean review-mode build, and kind:review records count in no gap bucket", () => {
    const records: ReadRecord[] = [
      mustParseRecord("ts/01-clean-steer.json", {
        format: 2,
        kind: "build",
        time: "2026-12-06T01:00:00.000Z",
        session: knownSession("s1"),
        repository: repoKnown,
        skill: "typescript-design",
        mode: "steer",
        taskKind: "feature",
        rulesUsed: ["decide.brand"],
        filesOpened: ["SKILL.md"],
        outcome: { kind: "clean" },
        pushback: "none",
        commits: [commitA],
        note: "clean steer",
      }),
      mustParseRecord("ts/02-clean-review-build.json", {
        format: 2,
        kind: "build",
        time: "2026-12-06T02:00:00.000Z",
        session: knownSession("s2"),
        repository: repoKnown,
        skill: "typescript-design",
        mode: "review",
        taskKind: "review",
        rulesUsed: ["decide.brand"],
        filesOpened: ["SKILL.md"],
        outcome: { kind: "clean" },
        pushback: "none",
        commits: [commitA],
        note: "clean review-mode build",
      }),
      mustParseRecord("ts/03-clean-review-kind.json", {
        format: 2,
        kind: "review",
        time: "2026-12-06T03:00:00.000Z",
        session: knownSession("s3"),
        repository: repoKnown,
        skill: "typescript-design",
        reviewed: commitA,
        cleanRules: ["decide.brand"],
        note: "clean kind:review",
      }),
    ];
    const built = buildTrialReport({
      from: mustDate("2026-12-05"),
      until: mustDate("2026-12-19"),
      records,
      cases: [],
      changedRules: new Set(),
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.report.escapes).toBe(0);
    expect(built.report.matchedEscapes).toBe(0);
    expect(built.report.gapsBySource).toEqual({
      build: 0,
      review: 0,
      fix: 0,
      reviewFixOverlap: 0,
    });
  });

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
