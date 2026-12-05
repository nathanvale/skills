import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { testFolder } from "@repo/test-support";
import type { GitRunResult, GitRunner } from "../src/git-commits.ts";
import { stampBuildCommits } from "../src/git-commits.ts";
import { hostFrom } from "../src/host.ts";

const shaA = "1".repeat(40);
const shaB = "2".repeat(40);
const shaC = "3".repeat(40);

function scriptedGit(
  replies: Readonly<Record<string, GitRunResult>>,
): GitRunner {
  return (args) => {
    const key = args.join(" ");
    const reply = replies[key];
    if (reply === undefined)
      return Promise.reject(new Error(`Unexpected git call in test: ${key}`));
    return Promise.resolve(reply);
  };
}

describe("stampBuildCommits with injected GitRunner", () => {
  test("missing git binary or timeout returns unknown without throwing", async () => {
    const unavailable: GitRunner = () =>
      Promise.resolve({ ok: false, kind: "unavailable", detail: "ENOENT" });
    expect(await stampBuildCommits(shaA, unavailable)).toEqual({
      ok: true,
      commits: "unknown",
    });

    const timedOut: GitRunner = () =>
      Promise.resolve({ ok: false, kind: "unavailable", detail: "timeout" });
    expect(await stampBuildCommits(shaA, timedOut)).toEqual({
      ok: true,
      commits: "unknown",
    });
  });

  test("timeout during base resolution returns unknown rather than refusing the base", async () => {
    const git = scriptedGit({
      "rev-parse --is-inside-work-tree": { ok: true, stdout: "true\n" },
      "symbolic-ref --quiet HEAD": { ok: true, stdout: "refs/heads/main\n" },
      "rev-parse --verify --quiet HEAD^{commit}": {
        ok: true,
        stdout: `${shaB}\n`,
      },
      [`rev-parse --verify --quiet ${shaA}^{commit}`]: {
        ok: false,
        kind: "unavailable",
        detail: "timeout",
      },
    });
    expect(await stampBuildCommits(shaA, git)).toEqual({
      ok: true,
      commits: "unknown",
    });
  });

  test("ambiguous short SHA stderr is classified as ambiguous", async () => {
    const git = scriptedGit({
      "rev-parse --is-inside-work-tree": { ok: true, stdout: "true\n" },
      "symbolic-ref --quiet HEAD": { ok: true, stdout: "refs/heads/main\n" },
      "rev-parse --verify --quiet HEAD^{commit}": {
        ok: true,
        stdout: `${shaB}\n`,
      },
      "rev-parse --verify --quiet abcd^{commit}": {
        ok: false,
        kind: "exit",
        exitCode: 128,
        stderr: "error: short object ID abcd is ambiguous\n",
      },
    });
    expect(await stampBuildCommits("abcd", git)).toEqual({
      ok: false,
      kind: "ambiguous",
      raw: "abcd",
    });
  });

  test("a base starting with a hyphen is refused without being passed to rev-parse", async () => {
    const git = scriptedGit({
      "rev-parse --is-inside-work-tree": { ok: true, stdout: "true\n" },
      "symbolic-ref --quiet HEAD": { ok: true, stdout: "refs/heads/main\n" },
      "rev-parse --verify --quiet HEAD^{commit}": {
        ok: true,
        stdout: `${shaB}\n`,
      },
    });
    expect(await stampBuildCommits("--all", git)).toEqual({
      ok: false,
      kind: "unresolved",
      raw: "--all",
    });
  });

  test("malformed SHA output from rev-list falls back to unknown", async () => {
    const git = scriptedGit({
      "rev-parse --is-inside-work-tree": { ok: true, stdout: "true\n" },
      "symbolic-ref --quiet HEAD": { ok: true, stdout: "refs/heads/main\n" },
      "rev-parse --verify --quiet HEAD^{commit}": {
        ok: true,
        stdout: `${shaC}\n`,
      },
      [`rev-parse --verify --quiet ${shaA}^{commit}`]: {
        ok: true,
        stdout: `${shaA}\n`,
      },
      [`merge-base --is-ancestor ${shaA} ${shaC}`]: { ok: true, stdout: "" },
      [`rev-list --first-parent ${shaA}..${shaC}`]: {
        ok: true,
        stdout: "not-a-valid-sha\n",
      },
    });
    expect(await stampBuildCommits(shaA, git)).toEqual({
      ok: true,
      commits: "unknown",
    });
  });

  test("hostFrom with a PATH lacking git sets gitPath to null", () => {
    const folder = testFolder("skills-rt-63-nogit-");
    try {
      const host = hostFrom({ PATH: folder }, folder, "1.4.4");
      expect(host.gitPath).toBeNull();
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
