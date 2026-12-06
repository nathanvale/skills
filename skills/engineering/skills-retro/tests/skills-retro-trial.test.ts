import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { baseEnv, envelopeOf, runCli } from "@repo/use-records/testing";
import { plant } from "./support/records.ts";

setDefaultTimeout(60_000);

const skillFolder = join(import.meta.dir, "..");
const cli = join(skillFolder, "dist", "cli.mjs");

function git(repo: string, ...args: readonly string[]): string {
  const ran = Bun.spawnSync(["git", "-C", repo, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (ran.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${ran.stderr.toString()}`);
  }
  return ran.stdout.toString().trim();
}

function writeTrialFile(
  dir: string,
  name: string,
  payload: {
    readonly arm:
      | { readonly kind: "old" | "new"; readonly commit: string }
      | { readonly kind: "no-skill" };
    readonly passed: boolean;
    readonly model?: string;
    readonly costUsd?: number;
  },
): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, name),
    `${JSON.stringify({
      format: 1,
      time: "2026-12-20T03:00:00.000Z",
      arm: payload.arm,
      pins: {
        model: payload.model ?? "neon-medium",
        harness: "neon-run",
        turnLimit: 12,
      },
      passed: payload.passed,
      checks: [{ name: "behaviour", exitCode: payload.passed ? 0 : 1 }],
      ...(payload.costUsd === undefined ? {} : { costUsd: payload.costUsd }),
    })}\n`,
  );
}

function writeBatch(
  dir: string,
  prefix: string,
  arm:
    | { readonly kind: "old" | "new"; readonly commit: string }
    | { readonly kind: "no-skill" },
  passed: number,
  total: number,
  options: { readonly model?: string; readonly costUsd?: number } = {},
): void {
  for (let index = 0; index < total; index += 1) {
    writeTrialFile(dir, `${prefix}-${String(index)}.json`, {
      arm,
      passed: index < passed,
      ...(options.model === undefined ? {} : { model: options.model }),
      ...(options.costUsd === undefined ? {} : { costUsd: options.costUsd }),
    });
  }
}

describe("skills-retro trial report", () => {
  test("reports trial totals, rules changed from git commits, verdicts, cost and refuses symlinks in results", () => {
    const root = testFolder("retro-trial-e2e");
    const state = join(root, "state");
    const repo = join(root, "repo");
    const pack = join(repo, "evals", "skill-rules");
    try {
      mkdirSync(repo, { recursive: true });
      git(repo, "init", "-q");
      git(repo, "config", "user.email", "test@example.com");
      git(repo, "config", "user.name", "Test");

      const bunSkill = join(repo, "skills", "experimental", "bun-design");
      const cbSkill = join(repo, "skills", "engineering", "codebase-design");
      mkdirSync(bunSkill, { recursive: true });
      mkdirSync(cbSkill, { recursive: true });
      writeFileSync(
        join(bunSkill, "SKILL.md"),
        [
          "## Decide",
          "- `decide.isolate-env-and-entry` Old wording.",
          "- `decide.spawn-explicitly` Unchanged wording.",
        ].join("\n"),
      );
      writeFileSync(
        join(cbSkill, "SKILL.md"),
        "- `check.hide-complexity` Old codebase wording.\n",
      );
      git(repo, "add", "skills");
      git(repo, "commit", "-q", "-m", "old skills");
      const oldCommit = git(repo, "rev-parse", "HEAD");

      writeFileSync(
        join(bunSkill, "SKILL.md"),
        [
          "## Decide",
          "- `decide.isolate-env-and-entry` New clearer wording.",
          "- `decide.spawn-explicitly` Unchanged wording.",
        ].join("\n"),
      );
      git(repo, "add", "skills");
      git(repo, "commit", "-q", "-m", "update isolate-env rule");
      const newCommit = git(repo, "rev-parse", "HEAD");

      plant(state, "bun-design", {
        "01-clean.json": JSON.stringify({
          format: 2,
          kind: "build",
          time: "2026-12-06T01:00:00.000Z",
          session: { kind: "known", id: "s1" },
          repository: { kind: "known", id: "nathanvale/skills" },
          skill: "bun-design",
          mode: "steer",
          taskKind: "feature",
          rulesUsed: ["decide.isolate-env-and-entry"],
          filesOpened: ["SKILL.md"],
          outcome: { kind: "clean" },
          pushback: "none",
          commits: [oldCommit],
          note: "clean build",
        }),
        "02-build-gap.json": JSON.stringify({
          format: 2,
          kind: "build",
          time: "2026-12-06T02:00:00.000Z",
          session: { kind: "known", id: "s2" },
          repository: { kind: "known", id: "nathanvale/skills" },
          skill: "bun-design",
          mode: "steer",
          taskKind: "feature",
          rulesUsed: ["decide.isolate-env-and-entry"],
          filesOpened: ["SKILL.md"],
          outcome: {
            kind: "gap",
            gap: { kind: "unclear", rule: "decide.isolate-env-and-entry" },
          },
          pushback: "none",
          commits: [oldCommit],
          note: "build gap",
        }),
        "03-escape.json": JSON.stringify({
          format: 2,
          kind: "finding",
          source: "fix",
          priority: "P1",
          time: "2026-12-07T02:00:00.000Z",
          session: { kind: "known", id: "f1" },
          repository: { kind: "known", id: "nathanvale/skills" },
          skill: "bun-design",
          rule: "decide.isolate-env-and-entry",
          gap: "unclear",
          why: "escaped to prod",
          file: "src/cli.ts",
          line: 4,
          introducedBy: oldCommit,
          fixedIn: newCommit,
          finding: "https://github.com/nathanvale/skills/pull/9#r1",
          expected: "env=false",
          actual: "loaded dotenv",
          note: "fix escape",
        }),
      });
      plant(state, "none", {
        "04-none-escape.json": JSON.stringify({
          format: 2,
          kind: "finding",
          source: "fix",
          priority: "P1",
          time: "2026-12-08T02:00:00.000Z",
          session: { kind: "known", id: "f2" },
          repository: { kind: "known", id: "nathanvale/skills" },
          skill: "none",
          rule: "none",
          gap: "missing-rule",
          why: "not a design skill",
          file: "src/other.ts",
          line: 2,
          introducedBy: oldCommit,
          fixedIn: newCommit,
          finding: "https://github.com/nathanvale/skills/pull/9#r2",
          expected: "ok",
          actual: "broken",
          note: "none escape",
        }),
      });
      plant(state, "codebase-design", {
        "05-unchecked-1.json": JSON.stringify({
          format: 2,
          kind: "build",
          time: "2026-12-09T01:00:00.000Z",
          session: { kind: "known", id: "s10" },
          repository: { kind: "known", id: "nathanvale/skills" },
          skill: "codebase-design",
          mode: "steer",
          taskKind: "feature",
          rulesUsed: ["check.hide-complexity"],
          filesOpened: ["SKILL.md"],
          outcome: {
            kind: "gap",
            gap: { kind: "unclear", rule: "check.hide-complexity" },
          },
          pushback: "none",
          commits: "unknown",
          note: "unchecked 1",
        }),
        "06-unchecked-2.json": JSON.stringify({
          format: 2,
          kind: "build",
          time: "2026-12-09T02:00:00.000Z",
          session: { kind: "known", id: "s11" },
          repository: { kind: "known", id: "nathanvale/skills" },
          skill: "codebase-design",
          mode: "steer",
          taskKind: "feature",
          rulesUsed: ["check.hide-complexity"],
          filesOpened: ["SKILL.md"],
          outcome: {
            kind: "gap",
            gap: { kind: "unclear", rule: "check.hide-complexity" },
          },
          pushback: "none",
          commits: "unknown",
          note: "unchecked 2",
        }),
      });

      const fixedCase = join(
        pack,
        "bun-design--decide.isolate-env-and-entry--unclear",
      );
      writeBatch(
        join(fixedCase, "results"),
        "old",
        { kind: "old", commit: oldCommit },
        1,
        5,
        { costUsd: 0.2 },
      );
      writeBatch(
        join(fixedCase, "results"),
        "new",
        { kind: "new", commit: newCommit },
        5,
        5,
        { costUsd: 0.2 },
      );
      writeBatch(
        join(fixedCase, "results"),
        "noskill",
        { kind: "no-skill" },
        0,
        5,
        { costUsd: 0.1 },
      );
      writeBatch(
        join(fixedCase, "sibling", "results"),
        "new",
        { kind: "new", commit: newCommit },
        5,
        5,
        { costUsd: 0.2 },
      );

      const decoyTarget = join(root, "outside.json");
      writeFileSync(decoyTarget, '{"format":1}\n');
      symlinkSync(decoyTarget, join(fixedCase, "results", "zz-symlink.json"));

      const falseAlarmCase = join(
        pack,
        "node-design--decide.bound-buffers--unclear",
      );
      writeBatch(
        join(falseAlarmCase, "results"),
        "old",
        { kind: "old", commit: oldCommit },
        4,
        5,
      );

      const redundantCase = join(
        pack,
        "typescript-design--decide.brand--unclear",
      );
      writeBatch(
        join(redundantCase, "results"),
        "old",
        { kind: "old", commit: oldCommit },
        5,
        5,
      );
      writeBatch(
        join(redundantCase, "results"),
        "noskill",
        { kind: "no-skill" },
        5,
        5,
      );

      const ran = runCli(
        cli,
        [
          "trial",
          "report",
          "--from",
          "2026-12-05",
          "--until",
          "2026-12-19",
          "--repo",
          repo,
          "--json",
        ],
        { cwd: root, env: baseEnv(state) },
      );

      expect(ran.exitCode).toBe(0);
      const envelope = envelopeOf(ran);
      expect(envelope).toMatchObject({
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          data: {
            escapes: 2,
            matchedEscapes: 1,
            gapsBySource: { build: 3, review: 0, fix: 2 },
            rulesChanged: ["bun-design:decide.isolate-env-and-entry"],
            fixedCases: [
              { caseId: "bun-design--decide.isolate-env-and-entry--unclear" },
            ],
            falseAlarms: [
              { caseId: "node-design--decide.bound-buffers--unclear" },
            ],
            redundantCases: [
              {
                caseId: "typescript-design--decide.brand--unclear",
                noSkill: { passed: 5, total: 5 },
                message: "redundant: the model already applies this rule",
              },
            ],
            uncheckedPatterns: [
              "codebase-design:check.hide-complexity:unclear",
            ],
            totalRuns: 35,
            refusedResults: [{ file: "results/zz-symlink.json" }],
          },
        },
      });
      const message: unknown =
        typeof envelope === "object" && envelope !== null
          ? Reflect.get(envelope, "message")
          : undefined;
      expect(typeof message).toBe("string");
      if (typeof message === "string") {
        expect(message).not.toContain("%");
        expect(message).toContain("k=5");
        expect(message).toContain(
          "redundant: the model already applies this rule",
        );
        expect(message).toContain("$3.50");
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("refuses reversed date range, missing repo, missing pack and mixed pins", () => {
    const root = testFolder("retro-trial-refusals");
    const state = join(root, "state");
    const repo = join(root, "repo");
    const pack = join(root, "pack");
    try {
      mkdirSync(repo, { recursive: true });
      mkdirSync(pack, { recursive: true });

      const reversed = runCli(
        cli,
        [
          "trial",
          "report",
          "--from",
          "2026-12-20",
          "--until",
          "2026-12-05",
          "--repo",
          repo,
          "--pack",
          pack,
          "--json",
        ],
        { cwd: root, env: baseEnv(state) },
      );
      expect(reversed.exitCode).toBe(3);
      expect(envelopeOf(reversed)).toMatchObject({
        result: { causeCode: "DOMAIN_TRIAL_DATE_INVALID" },
      });

      const missingRepo = runCli(
        cli,
        [
          "trial",
          "report",
          "--from",
          "2026-12-05",
          "--until",
          "2026-12-19",
          "--repo",
          join(root, "no-such-repo"),
          "--pack",
          pack,
          "--json",
        ],
        { cwd: root, env: baseEnv(state) },
      );
      expect(missingRepo.exitCode).toBe(3);
      expect(envelopeOf(missingRepo)).toMatchObject({
        result: { causeCode: "DOMAIN_TRIAL_REPO_MISSING" },
      });

      const missingPack = runCli(
        cli,
        [
          "trial",
          "report",
          "--from",
          "2026-12-05",
          "--until",
          "2026-12-19",
          "--repo",
          repo,
          "--pack",
          join(root, "no-such-pack"),
          "--json",
        ],
        { cwd: root, env: baseEnv(state) },
      );
      expect(missingPack.exitCode).toBe(3);
      expect(envelopeOf(missingPack)).toMatchObject({
        result: { causeCode: "DOMAIN_RETRO_PACK_MISSING" },
      });

      const mixedCase = join(
        pack,
        "bun-design--decide.spawn-explicitly--unclear",
      );
      const shaA = "a".repeat(40);
      const shaB = "b".repeat(40);
      writeBatch(
        join(mixedCase, "results"),
        "old",
        { kind: "old", commit: shaA },
        0,
        5,
        { model: "m1" },
      );
      writeBatch(
        join(mixedCase, "results"),
        "new",
        { kind: "new", commit: shaB },
        5,
        5,
        { model: "m2" },
      );

      const mixed = runCli(
        cli,
        [
          "trial",
          "report",
          "--from",
          "2026-12-05",
          "--until",
          "2026-12-19",
          "--repo",
          repo,
          "--pack",
          pack,
          "--json",
        ],
        { cwd: root, env: baseEnv(state) },
      );
      expect(mixed.exitCode).toBe(3);
      expect(envelopeOf(mixed)).toMatchObject({
        result: { causeCode: "DOMAIN_TRIAL_MIXED_PINS" },
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
