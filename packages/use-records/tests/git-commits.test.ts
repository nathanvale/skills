import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import type { GitRunResult, GitRunner } from "../src/git-commits.ts";
import {
  blameReviewFinding,
  gitRunnerFor,
  stampBuildCommits,
  stampFixFinding,
  stampReviewCommit,
} from "../src/git-commits.ts";
import { hostFrom } from "../src/host.ts";
import { lineNumber, sha, sourceFile } from "../src/use-record.ts";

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
      ...headReplies(shaB),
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
      const git = scriptedGit(headReplies(shaB));
      expect(await stampBuildCommits(badBase, git)).toEqual({
        ok: false,
        kind: "malformed",
        raw: badBase,
      });
    },
  );

  test("a well-formed base that git cannot resolve returns unknown", async () => {
    const git = scriptedGit({
      ...headReplies(shaB),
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
      ...headReplies(shaB),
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
      ...headReplies(shaC),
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

function must<T>(
  parsed: { ok: true; value: T } | { ok: false; reason: string },
): T {
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

function headReplies(
  head: string,
  parent?: string,
): Record<string, GitRunResult> {
  const base: Record<string, GitRunResult> = {
    "rev-parse --is-inside-work-tree": { ok: true, stdout: "true\n" },
    "symbolic-ref --quiet HEAD": { ok: true, stdout: "refs/heads/main\n" },
    "rev-parse --verify --quiet HEAD^{commit}": {
      ok: true,
      stdout: `${head}\n`,
    },
  };
  if (parent !== undefined) {
    base["rev-parse --verify --quiet HEAD^1^{commit}"] = {
      ok: true,
      stdout: `${parent}\n`,
    };
  }
  return base;
}

const fixDiffKey = `-c core.quotePath=false -c diff.mnemonicPrefix=false -c diff.noprefix=false diff --unified=0 --inter-hunk-context=0 --no-color --no-ext-diff ${shaB} ${shaC}`;

function fixGitRunner(
  diffOutput: string,
  extra: (args: readonly string[], key: string) => GitRunResult | undefined,
): GitRunner {
  const defaults = headReplies(shaC, shaB);
  return (args) => {
    const key = args.join(" ");
    const baseReply = defaults[key];
    if (baseReply !== undefined) return Promise.resolve(baseReply);
    if (args.includes("diff"))
      return Promise.resolve({ ok: true, stdout: diffOutput });
    const reply = extra(args, key);
    if (reply !== undefined) return Promise.resolve(reply);
    return Promise.reject(new Error(`Unexpected git call in test: ${key}`));
  };
}

const twoHunkDiff = [
  "diff --git a/src/a.ts b/src/a.ts",
  "index 1111111..2222222 100644",
  "--- a/src/a.ts",
  "+++ b/src/a.ts",
  "@@ -2 +2 @@",
  "-old line 2",
  "+new line 2",
  "@@ -5 +5 @@",
  "-old line 5",
  "+new line 5",
].join("\n");

describe("review and finding git stamping with injected GitRunner", () => {
  test("stampReviewCommit returns HEAD or unknown when git is unavailable", async () => {
    const unavailable: GitRunner = () =>
      Promise.resolve({ ok: false, kind: "unavailable", detail: "ENOENT" });
    expect(await stampReviewCommit(unavailable)).toBe("unknown");

    const git = scriptedGit(headReplies(shaB));
    expect(await stampReviewCommit(git)).toEqual(must(sha(shaB)));
  });

  test("blameReviewFinding blames the file and line at HEAD using --first-parent", async () => {
    const git = scriptedGit({
      ...headReplies(shaB),
      [`blame --first-parent --line-porcelain -L 4,4 ${shaB} -- src/a.ts`]: {
        ok: true,
        stdout: `${shaA} 4 4 1\nauthor Test\n\tconst bad = true;\n`,
      },
    });
    expect(
      await blameReviewFinding(
        must(sourceFile("src/a.ts")),
        must(lineNumber(4)),
        git,
      ),
    ).toEqual(must(sha(shaA)));
  });

  test("stampFixFinding diffs HEAD^1 to HEAD, blames in HEAD^1, and picks newest by first-parent order", async () => {
    const diffOutput = [
      "diff --git a/src/a.ts b/src/a.ts",
      "index 1111111..2222222 100644",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -2 +2 @@",
      "-old line 2",
      "+new line 2",
      "@@ -5,2 +5,2 @@",
      "-old line 5",
      "-old line 6",
      "+new line 5",
      "+new line 6",
    ].join("\n");
    const blameOutput = [
      `${shaA} 2 2 1`,
      "author Test",
      "\told line 2",
      `${shaB} 5 5 1`,
      "author Test",
      "\told line 5",
      `${shaA} 6 6 1`,
      "author Test",
      "\told line 6",
    ].join("\n");
    const git = scriptedGit({
      ...headReplies(shaC, shaB),
      [fixDiffKey]: { ok: true, stdout: diffOutput },
      [`blame --first-parent --line-porcelain -L 2,2 -L 5,6 ${shaB} -- src/a.ts`]:
        { ok: true, stdout: blameOutput },
      [`merge-base --is-ancestor ${shaA} ${shaB}`]: { ok: true, stdout: "" },
    });
    expect(await stampFixFinding(null, git)).toEqual({
      ok: true,
      fixedIn: must(sha(shaC)),
      file: must(sourceFile("src/a.ts")),
      line: must(lineNumber(2)),
      introducedBy: must(sha(shaB)),
    });
    expect(await stampFixFinding(shaA, git)).toEqual({
      ok: false,
      kind: "stamped",
      raw: shaA,
    });
  });

  test("stampFixFinding falls back to --introduced-by when blame yields no commit", async () => {
    const diffOutput = [
      "diff --git a/src/a.ts b/src/a.ts",
      "index 1111111..2222222 100644",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -2 +2 @@",
      "-old line 2",
      "+new line 2",
    ].join("\n");
    const git = scriptedGit({
      ...headReplies(shaC, shaB),
      [fixDiffKey]: { ok: true, stdout: diffOutput },
      [`blame --first-parent --line-porcelain -L 2,2 ${shaB} -- src/a.ts`]: {
        ok: false,
        kind: "exit",
        exitCode: 128,
        stderr: "fatal: no such path\n",
      },
      [`rev-parse --verify ${shaA}^{commit}`]: {
        ok: true,
        stdout: `${shaA}\n`,
      },
    });
    expect(await stampFixFinding(shaA, git)).toEqual({
      ok: true,
      fixedIn: must(sha(shaC)),
      file: must(sourceFile("src/a.ts")),
      line: must(lineNumber(2)),
      introducedBy: must(sha(shaA)),
    });
  });

  test("stampFixFinding returns unknown introducedBy on add-only fix and refuses --introduced-by equal to HEAD", async () => {
    const diffOutput = [
      "diff --git a/src/a.ts b/src/a.ts",
      "index 1111111..2222222 100644",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -3,0 +4,2 @@",
      "+added 1",
      "+added 2",
    ].join("\n");
    const git = scriptedGit({
      ...headReplies(shaC, shaB),
      [fixDiffKey]: { ok: true, stdout: diffOutput },
      [`rev-parse --verify ${shaC}^{commit}`]: {
        ok: true,
        stdout: `${shaC}\n`,
      },
    });
    expect(await stampFixFinding(null, git)).toEqual({
      ok: true,
      fixedIn: must(sha(shaC)),
      file: must(sourceFile("src/a.ts")),
      line: must(lineNumber(4)),
      introducedBy: "unknown",
    });
    expect(await stampFixFinding(shaC, git)).toEqual({
      ok: false,
      kind: "self-commit",
      raw: shaC,
    });
  });

  test("stampFixFinding handles root commit with no parent as unknown", async () => {
    const git = scriptedGit({
      ...headReplies(shaA),
      "rev-parse --verify --quiet HEAD^1^{commit}": {
        ok: false,
        kind: "exit",
        exitCode: 128,
        stderr: "fatal: Needed a single revision\n",
      },
    });
    expect(await stampFixFinding(null, git)).toEqual({
      ok: true,
      fixedIn: must(sha(shaA)),
      file: "unknown",
      line: "unknown",
      introducedBy: "unknown",
    });
  });

  test.each([
    [
      "exit 128",
      {
        ok: false,
        kind: "exit",
        exitCode: 128,
        stderr: "fatal: Not a valid commit name\n",
      } as const,
    ],
    ["timeout", { ok: false, kind: "unavailable", detail: "timeout" } as const],
    [
      "unavailable",
      { ok: false, kind: "unavailable", detail: "ENOENT" } as const,
    ],
  ])(
    "stampFixFinding returns unknown when merge-base --is-ancestor fails (%s) rather than keeping an older candidate",
    async (_label, mergeBaseFailure) => {
      const blameOutput = `${shaA} 2 2 1\nauthor Test\n\told line 2\n${shaB} 5 5 1\nauthor Test\n\told line 5\n`;
      const git = fixGitRunner(twoHunkDiff, (args, key) => {
        if (args[0] === "blame") return { ok: true, stdout: blameOutput };
        if (key === `merge-base --is-ancestor ${shaA} ${shaB}`)
          return mergeBaseFailure;
        return undefined;
      });
      expect(await stampFixFinding(null, git)).toEqual({
        ok: true,
        fixedIn: must(sha(shaC)),
        file: must(sourceFile("src/a.ts")),
        line: must(lineNumber(2)),
        introducedBy: "unknown",
      });
    },
  );

  test("stampFixFinding keeps the newer candidate when merge-base --is-ancestor returns exit 1", async () => {
    const blameOutput = `${shaB} 2 2 1\nauthor Test\n\told line 2\n${shaA} 5 5 1\nauthor Test\n\told line 5\n`;
    const git = fixGitRunner(twoHunkDiff, (args, key) => {
      if (args[0] === "blame") return { ok: true, stdout: blameOutput };
      if (key === `merge-base --is-ancestor ${shaB} ${shaA}`)
        return { ok: false, kind: "exit", exitCode: 1, stderr: "" };
      return undefined;
    });
    expect(await stampFixFinding(null, git)).toEqual({
      ok: true,
      fixedIn: must(sha(shaC)),
      file: must(sourceFile("src/a.ts")),
      line: must(lineNumber(2)),
      introducedBy: must(sha(shaB)),
    });
  });

  test("stampFixFinding returns unknown when any nonempty blame target fails instead of returning another target's commit", async () => {
    const twoFileDiff = [
      "diff --git a/src/a.ts b/src/a.ts",
      "index 1111111..2222222 100644",
      "--- a/src/a.ts",
      "+++ b/src/a.ts",
      "@@ -2 +2 @@",
      "-old a",
      "+new a",
      "diff --git a/src/b.ts b/src/b.ts",
      "index 3333333..4444444 100644",
      "--- a/src/b.ts",
      "+++ b/src/b.ts",
      "@@ -4 +4 @@",
      "-old b",
      "+new b",
    ].join("\n");
    const git = fixGitRunner(twoFileDiff, (args) => {
      if (args[0] === "blame" && args.includes("src/a.ts"))
        return { ok: true, stdout: `${shaA} 2 2 1\nauthor Test\n\told a\n` };
      if (args[0] === "blame" && args.includes("src/b.ts"))
        return { ok: false, kind: "unavailable", detail: "output-truncated" };
      return undefined;
    });
    expect(await stampFixFinding(null, git)).toEqual({
      ok: true,
      fixedIn: must(sha(shaC)),
      file: must(sourceFile("src/a.ts")),
      line: must(lineNumber(2)),
      introducedBy: "unknown",
    });
  });

  test.each([
    ["non-hex", "xyz!"],
    ["rev expression", "HEAD~1"],
    ["branch name", "main"],
    ["3-char hex", "abc"],
    ["41-char hex", "a".repeat(41)],
  ])(
    "stampFixFinding refuses malformed --introduced-by (%s) without calling git",
    async (_label, badSha) => {
      const git = scriptedGit({});
      expect(await stampFixFinding(badSha, git)).toEqual({
        ok: false,
        kind: "malformed",
        raw: badSha,
      });
    },
  );
});
