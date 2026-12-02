import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type GitOutcome, git, gitOutcome } from "./support/git-fixture.ts";
import {
  commitPaths,
  installDependencies,
  type RepositoryCopy,
  repositoryCopy,
} from "./support/repository-copy.ts";

const setupMilliseconds = 180_000;
const hookMilliseconds = 120_000;
const fallowRefusal = "pre-commit: fallow found new problems";
const repairLine =
  "Repair: correct each one in code, stage the change, and commit again.";
const mainOnlyConfigLine = '"ignoreDependencies": ["agent-gates"],';
const plantedFile = "packages/test-support/src/planted-unused.ts";

function withMainOnlyIgnore(root: string): void {
  const file = join(root, ".fallowrc.json");
  const config = readFileSync(file, "utf8");
  if (!config.includes(mainOnlyConfigLine))
    throw new Error(
      `.fallowrc.json no longer holds ${mainOnlyConfigLine}. Repair: point the fixture at a line main can change.`,
    );
  writeFileSync(
    file,
    config.replace(
      mainOnlyConfigLine,
      '"ignoreDependencies": ["agent-gates", "main-only-fixture"],',
    ),
  );
}

function commitThroughHook(root: string): GitOutcome {
  return gitOutcome(root, hookMilliseconds, "commit", "--quiet", "--no-edit");
}

function stagePlantedProblem(root: string): void {
  writeFileSync(join(root, plantedFile), "export const plantedUnused = 1;\n");
  git(root, "add", "--", plantedFile);
}

function removePlantedProblem(root: string): void {
  git(root, "rm", "--quiet", "--cached", "--ignore-unmatch", "--", plantedFile);
  rmSync(join(root, plantedFile), { force: true });
}

function refusal(outcome: GitOutcome) {
  return {
    exitCode: outcome.exitCode,
    refusedByFallow: outcome.stderr.includes(fallowRefusal),
    repairLine: outcome.stderr.includes(repairLine),
    namesPlantedFile: outcome.stderr.includes(plantedFile),
    namesMainOnlyLine: outcome.stderr.includes("main-only-fixture"),
  };
}

describe("the pre-commit fallow gate on a branch behind origin/main", () => {
  let copy: RepositoryCopy;
  beforeAll(() => {
    copy = repositoryCopy("pre-commit-fallow-base-");
    installDependencies(copy.root);
    git(copy.root, "config", "core.hooksPath", ".githooks");
    git(copy.root, "switch", "--quiet", "--create", "feature");
    writeFileSync(join(copy.root, "feature-note.txt"), "feature work\n");
    commitPaths(copy.root, "feature work", ["feature-note.txt"]);
    git(copy.root, "switch", "--quiet", "main");
    withMainOnlyIgnore(copy.root);
    const mainCommit = commitPaths(copy.root, "main changes fallow config", [
      ".fallowrc.json",
    ]);
    git(copy.root, "update-ref", "refs/remotes/origin/main", mainCommit);
    git(copy.root, "switch", "--quiet", "feature");
  }, setupMilliseconds);
  afterAll(() => rmSync(copy.folder, { recursive: true, force: true }));

  test(
    "refuses an ordinary commit whose staged change adds an unused file",
    () => {
      stagePlantedProblem(copy.root);
      try {
        expect(refusal(commitThroughHook(copy.root))).toEqual({
          exitCode: 1,
          refusedByFallow: true,
          repairLine: true,
          namesPlantedFile: true,
          namesMainOnlyLine: false,
        });
      } finally {
        removePlantedProblem(copy.root);
      }
    },
    hookMilliseconds,
  );

  test(
    "refuses a merge of origin/main whose own staged change adds an unused file, without blaming main's config line",
    () => {
      git(
        copy.root,
        "merge",
        "--quiet",
        "--no-ff",
        "--no-commit",
        "origin/main",
      );
      stagePlantedProblem(copy.root);
      try {
        expect(refusal(commitThroughHook(copy.root))).toEqual({
          exitCode: 1,
          refusedByFallow: true,
          repairLine: true,
          namesPlantedFile: true,
          namesMainOnlyLine: false,
        });
      } finally {
        removePlantedProblem(copy.root);
        git(copy.root, "merge", "--abort");
      }
    },
    hookMilliseconds,
  );

  test(
    "passes a merge of origin/main that changed .fallowrc.json",
    () => {
      git(
        copy.root,
        "merge",
        "--quiet",
        "--no-ff",
        "--no-commit",
        "origin/main",
      );
      const outcome = commitThroughHook(copy.root);
      expect(outcome).toMatchObject({ exitCode: 0 });
      expect(
        git(copy.root, "rev-list", "--parents", "--max-count=1", "HEAD").split(
          " ",
        ).length,
      ).toBe(3);
      expect(
        git(copy.root, "worktree", "list", "--porcelain")
          .split("\n")
          .filter((line) => line.startsWith("worktree ")),
      ).toEqual([`worktree ${copy.root}`]);
    },
    hookMilliseconds,
  );

  test(
    "refuses a commit when origin/main is missing, with a fetch repair",
    () => {
      const mainCommit = git(copy.root, "rev-parse", "origin/main");
      git(copy.root, "update-ref", "-d", "refs/remotes/origin/main");
      stagePlantedProblem(copy.root);
      try {
        const outcome = commitThroughHook(copy.root);
        expect({
          exitCode: outcome.exitCode,
          fetchRepair: outcome.stderr.includes(
            "Repair: run git fetch origin main, then commit again.",
          ),
        }).toEqual({ exitCode: 1, fetchRepair: true });
      } finally {
        removePlantedProblem(copy.root);
        git(copy.root, "update-ref", "refs/remotes/origin/main", mainCommit);
      }
    },
    hookMilliseconds,
  );
});
