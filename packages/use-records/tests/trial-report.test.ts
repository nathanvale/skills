import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { turnLimit } from "../src/eval-case.ts";
import { parseEvalResult } from "../src/eval-result.ts";
import type { GitRunner } from "../src/git-commits.ts";
import type { ReadRecord } from "../src/patterns-join.ts";
import { calendarDate } from "../src/recording-switch.ts";
import { ruleChangedBetween } from "../src/repo-rules.ts";
import {
  buildTrialReport,
  formatTrialReportMessage,
} from "../src/trial-report.ts";
import { parseUseRecord, sha, skillName, ruleId } from "../src/use-record.ts";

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

function mustSha(value: string) {
  const parsed = sha(value);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

function mustSkill(value: string) {
  const parsed = skillName(value);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

function mustRule(value: string) {
  const parsed = ruleId(value);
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
    expect(report.gapsBySource).toEqual({ build: 1, review: 2, fix: 2 });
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
});

function gitIn(folder: string): GitRunner {
  return (args) => {
    const ran = Bun.spawnSync(["git", "-C", folder, ...args], {
      stdout: "pipe",
      stderr: "pipe",
    });
    if (ran.exitCode === 0)
      return Promise.resolve({ ok: true, stdout: ran.stdout.toString() });
    return Promise.resolve({
      ok: false,
      kind: "exit",
      exitCode: ran.exitCode,
      stderr: ran.stderr.toString(),
    });
  };
}

describe("ruleChangedBetween", () => {
  test("detects whole-bullet edits including indented code blocks and ignores edits to other rules", async () => {
    const repo = testFolder("repo-rules-git");
    try {
      const git = gitIn(repo);
      await git(["init", "-q"]);
      await git(["config", "user.email", "test@example.com"]);
      await git(["config", "user.name", "Test"]);

      const skillDir = join(
        repo,
        "skills",
        "experimental",
        "typescript-design",
      );
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(
        join(skillDir, "SKILL.md"),
        [
          "## Decide",
          "",
          "- `decide.brand` **Brand** every unit.",
          "",
          "  ```ts",
          "  type Ms = number;",
          "  ```",
          "",
          "- `decide.parse` **Parse** at the trust boundary.",
        ].join("\n"),
      );
      await git(["add", "skills/experimental/typescript-design/SKILL.md"]);
      await git(["commit", "-q", "-m", "initial"]);
      const first = await git(["rev-parse", "HEAD"]);
      expect(first.ok).toBe(true);
      if (!first.ok) return;

      writeFileSync(
        join(skillDir, "SKILL.md"),
        [
          "## Decide",
          "",
          "- `decide.brand` **Brand** every unit.",
          "",
          "  ```ts",
          '  type Ms = number & { readonly __brand: "Ms" };',
          "  ```",
          "",
          "- `decide.parse` **Parse** at the trust boundary.",
        ].join("\n"),
      );
      await git(["add", "skills/experimental/typescript-design/SKILL.md"]);
      await git(["commit", "-q", "-m", "edit brand code example"]);
      const second = await git(["rev-parse", "HEAD"]);
      expect(second.ok).toBe(true);
      if (!second.ok) return;

      const oldCommit = mustSha(first.stdout.trim());
      const newCommit = mustSha(second.stdout.trim());
      const skill = mustSkill("typescript-design");

      expect(
        await ruleChangedBetween({
          git,
          oldCommit,
          newCommit,
          skill,
          rule: mustRule("decide.brand"),
        }),
      ).toBe(true);

      expect(
        await ruleChangedBetween({
          git,
          oldCommit,
          newCommit,
          skill,
          rule: mustRule("decide.parse"),
        }),
      ).toBe(false);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});

void turnLimit;
