import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import type { GitRunResult, GitRunner } from "../src/git-commits.ts";
import { gitRunnerFor, stampBuildCommits } from "../src/git-commits.ts";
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
      [`rev-parse --verify ${shaA}^{commit}`]: {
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

  test.each([
    ["leading dash", "--all"],
    ["range", `${shaA}..${shaB}`],
    ["search syntax", ":/commit"],
    ["whitespace", `${shaA} extra`],
  ])(
    "a malformed base (%s) is refused without being passed to rev-parse",
    async (_label, badBase) => {
      const git = scriptedGit({
        "rev-parse --is-inside-work-tree": { ok: true, stdout: "true\n" },
        "symbolic-ref --quiet HEAD": { ok: true, stdout: "refs/heads/main\n" },
        "rev-parse --verify --quiet HEAD^{commit}": {
          ok: true,
          stdout: `${shaB}\n`,
        },
      });
      expect(await stampBuildCommits(badBase, git)).toEqual({
        ok: false,
        kind: "malformed",
        raw: badBase,
      });
    },
  );

  test("a well-formed base that git cannot resolve returns unknown", async () => {
    const git = scriptedGit({
      "rev-parse --is-inside-work-tree": { ok: true, stdout: "true\n" },
      "symbolic-ref --quiet HEAD": { ok: true, stdout: "refs/heads/main\n" },
      "rev-parse --verify --quiet HEAD^{commit}": {
        ok: true,
        stdout: `${shaB}\n`,
      },
      [`rev-parse --verify ${shaA}^{commit}`]: {
        ok: false,
        kind: "exit",
        exitCode: 128,
        stderr: "fatal: Needed a single revision\n",
      },
    });
    expect(await stampBuildCommits(shaA, git)).toEqual({
      ok: true,
      commits: "unknown",
    });
  });

  test("a non-commit object (tree or blob) is refused as malformed", async () => {
    const git = scriptedGit({
      "rev-parse --is-inside-work-tree": { ok: true, stdout: "true\n" },
      "symbolic-ref --quiet HEAD": { ok: true, stdout: "refs/heads/main\n" },
      "rev-parse --verify --quiet HEAD^{commit}": {
        ok: true,
        stdout: `${shaB}\n`,
      },
      [`rev-parse --verify ${shaA}^{commit}`]: {
        ok: false,
        kind: "exit",
        exitCode: 128,
        stderr: `error: ${shaA}^{commit}: expected commit type, but the object dereferences to tree type\nfatal: Needed a single revision\n`,
      },
    });
    expect(await stampBuildCommits(shaA, git)).toEqual({
      ok: false,
      kind: "malformed",
      raw: shaA,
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
      [`rev-parse --verify ${shaA}^{commit}`]: {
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

  test("gitRunnerFor with null envPath treats git as unavailable without invoking programs.inspect", async () => {
    let called = false;
    const programs: ProgramsCapability = {
      inspect: () => {
        called = true;
        return Promise.reject(new Error("inspect must not be called"));
      },
      supplied: () => Promise.reject(new Error("unexpected")),
      domain: () => {
        throw new Error("unexpected");
      },
    };
    const parsePath = (_value: string): ParsedPath => {
      throw new Error("parsePath must not be called");
    };
    const folder = testFolder("skills-rt-63-noenv-");
    try {
      const runner = gitRunnerFor(
        programs,
        parsePath,
        folder,
        join(folder, "git"),
        null,
      );
      expect(await runner(["rev-parse", "--is-inside-work-tree"])).toEqual({
        ok: false,
        kind: "unavailable",
        detail: "ENOENT",
      });
      expect(called).toBe(false);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
