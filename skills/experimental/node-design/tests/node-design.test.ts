import { expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  baseEnv,
  recordsIn,
  runCli,
  testSkillPackage,
} from "@repo/use-records/testing";

testSkillPackage(join(import.meta.dir, ".."), {
  counts: { decide: 11, check: 40, row: 28 },
  taskKind: "child-processes",
});

test("node-design bundled CLI records review and fix findings including --skill none", () => {
  const root = testFolder("skills-rt-64-node-");
  const state = join(root, "state");
  const repo = join(root, "repo");
  mkdirSync(state, { recursive: true });
  mkdirSync(repo, { recursive: true });
  const cli = join(import.meta.dir, "..", "dist", "cli.mjs");
  const gitEnv = {
    PATH: process.env.PATH ?? "",
    HOME: state,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Test Author",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test Author",
    GIT_COMMITTER_EMAIL: "test@example.com",
    GIT_AUTHOR_DATE: "2026-12-05T00:00:00Z",
    GIT_COMMITTER_DATE: "2026-12-05T00:00:00Z",
  };
  const git = (args: readonly string[]): string => {
    const res = Bun.spawnSync(["git", "--no-pager", ...args], {
      cwd: repo,
      env: gitEnv,
      stdout: "pipe",
      stderr: "pipe",
    });
    if (res.exitCode !== 0) throw new Error(res.stderr.toString());
    return res.stdout.toString().trim();
  };
  try {
    git(["init", "-b", "main"]);
    writeFileSync(
      join(repo, "worker.ts"),
      "const a = 1;\nconst leak = true;\n",
    );
    git(["add", "worker.ts"]);
    git(["commit", "-m", "introduce leak"]);
    const commitA = git(["rev-parse", "HEAD"]);

    writeFileSync(
      join(repo, "worker.ts"),
      "const a = 1;\nconst leak = false;\n",
    );
    git(["add", "worker.ts"]);
    git(["commit", "-m", "fix leak"]);
    const commitC = git(["rev-parse", "HEAD"]);

    const env = { ...baseEnv(state), GIT_CONFIG_NOSYSTEM: "1" };
    const noneFix = runCli(
      cli,
      [
        "report",
        "add",
        "--kind",
        "finding",
        "--source",
        "fix",
        "--skill",
        "none",
        "--priority",
        "P0",
        "--rule",
        "none",
        "--gap",
        "missing-rule",
        "--why",
        "Outside node-design.",
        "--finding",
        "https://github.com/example/widgets/pull/2#r1",
        "--expected",
        "Clean exit.",
        "--actual",
        "Leaked handle.",
        "--json",
      ],
      { cwd: repo, env },
    );
    expect(noneFix.exitCode).toBe(0);
    expect(
      recordsIn(join(state, "none", "records")).map((file) => file.body),
    ).toMatchObject([
      {
        format: 2,
        kind: "finding",
        source: "fix",
        skill: "none",
        rule: "none",
        file: "worker.ts",
        line: 2,
        introducedBy: commitA,
        fixedIn: commitC,
      },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
