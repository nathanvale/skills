import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import type { GitRunner } from "../src/git-commits.ts";
import { resolveChangedRules, ruleChangedBetween } from "../src/repo-rules.ts";
import { ruleId, sha, skillName } from "../src/use-record.ts";

const commitA = "a".repeat(40);
const commitB = "b".repeat(40);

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

function scrubbedGitEnv(): Record<string, string> {
  const env: Record<string, string> = {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("GIT_")) env[key] = value;
  }
  return env;
}

function gitIn(folder: string): GitRunner {
  const env = scrubbedGitEnv();
  return (args) => {
    const ran = Bun.spawnSync(["git", "-C", folder, ...args], {
      env,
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

async function initGitRepo(folder: string): Promise<GitRunner> {
  const git = gitIn(folder);
  await git(["init", "-q"]);
  await git(["config", "user.email", "test@example.com"]);
  await git(["config", "user.name", "Test"]);
  await git(["config", "maintenance.auto", "false"]);
  await git(["config", "gc.auto", "0"]);
  return git;
}

describe("ruleChangedBetween and resolveChangedRules", () => {
  test("detects whole-bullet edits, added/removed rules, bucket moves, and ignores column-0 prose edits", async () => {
    const repo = testFolder("repo-rules-git");
    try {
      const git = await initGitRepo(repo);

      const expDir = join(repo, "skills", "experimental", "typescript-design");
      mkdirSync(expDir, { recursive: true });
      writeFileSync(
        join(expDir, "SKILL.md"),
        [
          "## Decide",
          "",
          "- `decide.brand` **Brand** every unit.",
          "",
          "  ```ts",
          "  type Ms = number;",
          "  ```",
          "",
          "Trailing column-0 prose v1.",
          "",
          "- `decide.parse` **Parse** at the trust boundary.",
          "- `decide.removed` **Removed** later.",
        ].join("\n"),
      );
      await git(["add", "skills"]);
      await git(["commit", "-q", "-m", "initial"]);
      const first = await git(["rev-parse", "HEAD"]);
      expect(first.ok).toBe(true);
      if (!first.ok) return;

      const engDir = join(repo, "skills", "engineering", "typescript-design");
      mkdirSync(engDir, { recursive: true });
      rmSync(expDir, { recursive: true, force: true });
      writeFileSync(
        join(engDir, "SKILL.md"),
        [
          "## Decide",
          "",
          "- `decide.brand` **Brand** every unit.",
          "",
          "  ```ts",
          '  type Ms = number & { readonly __brand: "Ms" };',
          "  ```",
          "",
          "Trailing column-0 prose v2.",
          "",
          "- `decide.parse` **Parse** at the trust boundary.",
          "- `decide.added` **Added** rule.",
        ].join("\n"),
      );
      await git(["add", "-A", "skills"]);
      await git(["commit", "-q", "-m", "promote bucket and edit brand"]);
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
      ).toEqual({ ok: true, changed: true });

      expect(
        await ruleChangedBetween({
          git,
          oldCommit,
          newCommit,
          skill,
          rule: mustRule("decide.parse"),
        }),
      ).toEqual({ ok: true, changed: false });

      expect(
        await ruleChangedBetween({
          git,
          oldCommit,
          newCommit,
          skill,
          rule: mustRule("decide.added"),
        }),
      ).toEqual({ ok: true, changed: true });

      expect(
        await ruleChangedBetween({
          git,
          oldCommit,
          newCommit,
          skill,
          rule: mustRule("decide.removed"),
        }),
      ).toEqual({ ok: true, changed: true });

      expect(
        await ruleChangedBetween({
          git,
          oldCommit,
          newCommit,
          skill,
          rule: mustRule("decide.absent"),
        }),
      ).toEqual({ ok: true, changed: false });

      let lsTreeCalls = 0;
      const countingGit: GitRunner = async (args) => {
        if (args[0] === "ls-tree") lsTreeCalls += 1;
        return git(args);
      };
      const resolved = await resolveChangedRules(
        [
          {
            skill: "typescript-design",
            rule: "decide.brand",
            oldCommit,
            newCommit,
          },
          {
            skill: "typescript-design",
            rule: "decide.brand",
            oldCommit,
            newCommit,
          },
          {
            skill: "typescript-design",
            rule: "decide.parse",
            oldCommit,
            newCommit,
          },
        ],
        countingGit,
      );
      expect(resolved.ok).toBe(true);
      if (resolved.ok) {
        expect([...resolved.changed]).toEqual([
          "typescript-design:decide.brand",
        ]);
      }
      expect(lsTreeCalls).toBe(2);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test("reports a rule as changed when only its unindented lazy continuation line changes", async () => {
    const repo = testFolder("repo-rules-lazy");
    try {
      const git = await initGitRepo(repo);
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
          "continued without indent v1.",
          "- `decide.parse` **Parse** at the trust boundary.",
        ].join("\n"),
      );
      await git(["add", "skills"]);
      await git(["commit", "-q", "-m", "initial lazy continuation"]);
      const first = await git(["rev-parse", "HEAD"]);
      expect(first.ok).toBe(true);
      if (!first.ok) return;

      writeFileSync(
        join(skillDir, "SKILL.md"),
        [
          "## Decide",
          "",
          "- `decide.brand` **Brand** every unit.",
          "continued without indent v2.",
          "- `decide.parse` **Parse** at the trust boundary.",
        ].join("\n"),
      );
      await git(["add", "skills"]);
      await git(["commit", "-q", "-m", "edit lazy continuation line only"]);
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
      ).toEqual({ ok: true, changed: true });

      const resolved = await resolveChangedRules(
        [
          {
            skill: "typescript-design",
            rule: "decide.brand",
            oldCommit,
            newCommit,
          },
          {
            skill: "typescript-design",
            rule: "decide.parse",
            oldCommit,
            newCommit,
          },
        ],
        git,
      );
      expect(resolved.ok).toBe(true);
      if (resolved.ok) {
        expect([...resolved.changed]).toEqual([
          "typescript-design:decide.brand",
        ]);
      }
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test("ignores edits to a CommonMark HTML block immediately after a rule", async () => {
    const repo = testFolder("repo-rules-html-block");
    try {
      const git = await initGitRepo(repo);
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
          "<details>",
          "<summary>Notes v1</summary>",
          "</details>",
        ].join("\n"),
      );
      await git(["add", "skills"]);
      await git(["commit", "-q", "-m", "initial html block"]);
      const first = await git(["rev-parse", "HEAD"]);
      expect(first.ok).toBe(true);
      if (!first.ok) return;

      writeFileSync(
        join(skillDir, "SKILL.md"),
        [
          "## Decide",
          "",
          "- `decide.brand` **Brand** every unit.",
          "<details>",
          "<summary>Notes v2</summary>",
          "</details>",
        ].join("\n"),
      );
      await git(["add", "skills"]);
      await git(["commit", "-q", "-m", "edit html block only"]);
      const second = await git(["rev-parse", "HEAD"]);
      expect(second.ok).toBe(true);
      if (!second.ok) return;

      expect(
        await ruleChangedBetween({
          git,
          oldCommit: mustSha(first.stdout.trim()),
          newCommit: mustSha(second.stdout.trim()),
          skill: mustSkill("typescript-design"),
          rule: mustRule("decide.brand"),
        }),
      ).toEqual({ ok: true, changed: false });
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test("ignores edits to column-0 prose following an indented code block inside a rule", async () => {
    const repo = testFolder("repo-rules-indented-code");
    try {
      const git = await initGitRepo(repo);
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
          "      const x = 1;",
          "Trailing prose v1.",
        ].join("\n"),
      );
      await git(["add", "skills"]);
      await git(["commit", "-q", "-m", "initial indented code"]);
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
          "      const x = 1;",
          "Trailing prose v2.",
        ].join("\n"),
      );
      await git(["add", "skills"]);
      await git(["commit", "-q", "-m", "edit trailing prose only"]);
      const second = await git(["rev-parse", "HEAD"]);
      expect(second.ok).toBe(true);
      if (!second.ok) return;

      expect(
        await ruleChangedBetween({
          git,
          oldCommit: mustSha(first.stdout.trim()),
          newCommit: mustSha(second.stdout.trim()),
          skill: mustSkill("typescript-design"),
          rule: mustRule("decide.brand"),
        }),
      ).toEqual({ ok: true, changed: false });
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  test("refuses non-git repo, missing commit, and git timeout/truncated errors without treating rules as absent", async () => {
    const oldCommit = mustSha(commitA);
    const newCommit = mustSha(commitB);
    const pair = {
      skill: "typescript-design",
      rule: "decide.brand",
      oldCommit,
      newCommit,
    };

    const notGit: GitRunner = () =>
      Promise.resolve({
        ok: false,
        kind: "exit",
        exitCode: 128,
        stderr: "not a git repository",
      });
    const notGitResult = await resolveChangedRules([pair], notGit);
    expect(notGitResult.ok).toBe(false);
    if (!notGitResult.ok) expect(notGitResult.kind).toBe("not-git-repo");

    const missingCommit: GitRunner = (args) => {
      if (args[0] === "rev-parse")
        return Promise.resolve({ ok: true, stdout: ".git\n" });
      return Promise.resolve({
        ok: false,
        kind: "exit",
        exitCode: 128,
        stderr: "Not a valid object name",
      });
    };
    const missingResult = await resolveChangedRules([pair], missingCommit);
    expect(missingResult.ok).toBe(false);
    if (!missingResult.ok) expect(missingResult.kind).toBe("commit-missing");

    const singleArmMissing = await resolveChangedRules([], missingCommit, [
      oldCommit,
    ]);
    expect(singleArmMissing.ok).toBe(false);
    if (!singleArmMissing.ok)
      expect(singleArmMissing.kind).toBe("commit-missing");

    const timedOutGit: GitRunner = (args) => {
      if (args[0] === "rev-parse" || args[0] === "cat-file")
        return Promise.resolve({ ok: true, stdout: "" });
      return Promise.resolve({
        ok: false,
        kind: "unavailable",
        detail: "timeout",
      });
    };
    const timeoutResult = await resolveChangedRules([pair], timedOutGit);
    expect(timeoutResult.ok).toBe(false);
    if (!timeoutResult.ok) expect(timeoutResult.kind).toBe("git-failed");
  });
});
