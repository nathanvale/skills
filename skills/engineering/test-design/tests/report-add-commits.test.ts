import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  baseEnv,
  entriesIn,
  envelopeOf,
  matching,
  recordsIn,
  runCli,
} from "@repo/use-records/testing";

setDefaultTimeout(60_000);

const cli = join(import.meta.dir, "..", "dist", "cli.mjs");

const cleanArgs = [
  "report",
  "add",
  "--mode",
  "steer",
  "--task-kind",
  "durable-state",
  "--outcome",
  "clean",
  "--pushback",
  "none",
] as const;

function gitEnv(home: string): Record<string, string> {
  return {
    PATH: process.env.PATH ?? "",
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Test Author",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test Author",
    GIT_COMMITTER_EMAIL: "test@example.com",
    GIT_AUTHOR_DATE: "2026-12-05T00:00:00Z",
    GIT_COMMITTER_DATE: "2026-12-05T00:00:00Z",
  };
}

function runGit(
  cwd: string,
  home: string,
  args: readonly string[],
  stdin?: string,
): string {
  const ran = Bun.spawnSync(["git", "--no-pager", ...args], {
    cwd,
    env: gitEnv(home),
    stdin: stdin === undefined ? "ignore" : Buffer.from(stdin, "utf8"),
    stdout: "pipe",
    stderr: "pipe",
    timeout: 20_000,
  });
  if (ran.exitCode !== 0)
    throw new Error(
      `git ${args.join(" ")} failed (${String(ran.exitCode)}): ${ran.stderr.toString()}`,
    );
  return ran.stdout.toString().trim();
}

function initRepo(repo: string, home: string): void {
  mkdirSync(repo, { recursive: true });
  runGit(repo, home, ["init", "-b", "main"]);
}

function commitFile(
  repo: string,
  home: string,
  file: string,
  content: string,
  message: string,
): string {
  writeFileSync(join(repo, file), content);
  runGit(repo, home, ["add", file]);
  runGit(repo, home, ["commit", "-m", message]);
  return runGit(repo, home, ["rev-parse", "HEAD"]);
}

function inHarness<T>(
  run: (harness: {
    readonly state: string;
    readonly repo: string;
    readonly records: string;
  }) => T,
): T {
  const root = testFolder("skills-rt-63-");
  const state = join(root, "state");
  const repo = join(root, "repo");
  mkdirSync(state, { recursive: true });
  mkdirSync(repo, { recursive: true });
  try {
    return run({ state, repo, records: join(state, "test-design", "records") });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function addRecord(
  state: string,
  cwd: string,
  extraArgs: readonly string[] = [],
  extraEnv: Readonly<Record<string, string>> = {},
) {
  const ran = runCli(cli, [...cleanArgs, ...extraArgs, "--json"], {
    cwd,
    env: { ...baseEnv(state), GIT_CONFIG_NOSYSTEM: "1", ...extraEnv },
  });
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

function storedCommits(records: string): unknown {
  const [stored, ...others] = recordsIn(records);
  expect(others).toEqual([]);
  if (stored === undefined) throw new Error("Expected one stored record.");
  return Reflect.get(Object(stored.body), "commits");
}

function fastImportLinear(repo: string, home: string, count: number): string[] {
  const lines: string[] = [];
  for (let index = 1; index <= count; index += 1) {
    const stamp = String(1_764_892_800 + index);
    lines.push("commit refs/heads/main");
    lines.push(`mark :${String(index)}`);
    lines.push(`committer Test Author <test@example.com> ${stamp} +0000`);
    const message = `commit ${String(index)}\n`;
    lines.push(`data ${String(Buffer.byteLength(message))}`);
    lines.push(message);
    if (index > 1) lines.push(`from :${String(index - 1)}`);
    lines.push("M 100644 inline counter.txt");
    const body = `${String(index)}\n`;
    lines.push(`data ${String(Buffer.byteLength(body))}`);
    lines.push(body);
  }
  lines.push("done");
  runGit(repo, home, ["fast-import", "--quiet"], `${lines.join("\n")}\n`);
  runGit(repo, home, ["checkout", "-f", "main"]);
  return runGit(repo, home, ["rev-list", "--reverse", "HEAD"]).split("\n");
}

function findAmbiguousPrefix(shas: readonly string[]): string | null {
  const seen = new Set<string>();
  for (const commit of shas) {
    const prefix = commit.slice(0, 4);
    if (seen.has(prefix)) return prefix;
    seen.add(prefix);
  }
  return null;
}

describe("report add stamps format 2 build commits from git", () => {
  test("zero, one and many commits from --base are listed newest first as full 40-char SHAs", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const c1 = commitFile(repo, state, "a.txt", "1\n", "first");
      expect(addRecord(state, repo, ["--base", c1]).exitCode).toBe(0);
      expect(storedCommits(records)).toEqual([]);

      rmSync(records, { recursive: true, force: true });
      const c2 = commitFile(repo, state, "a.txt", "2\n", "second");
      expect(addRecord(state, repo, ["--base", c1]).exitCode).toBe(0);
      expect(storedCommits(records)).toEqual([c2]);

      rmSync(records, { recursive: true, force: true });
      const c3 = commitFile(repo, state, "a.txt", "3\n", "third");
      const c4 = commitFile(repo, state, "a.txt", "4\n", "fourth");
      expect(addRecord(state, repo, ["--base", c1]).exitCode).toBe(0);
      expect(storedCommits(records)).toEqual([c4, c3, c2]);
    });
  });

  test("a merge on the first-parent line lists the merge commit and omits side-branch commits", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const base = commitFile(repo, state, "base.txt", "base\n", "base");
      runGit(repo, state, ["checkout", "-b", "side"]);
      const sideOne = commitFile(repo, state, "side.txt", "s1\n", "side one");
      const sideTwo = commitFile(repo, state, "side.txt", "s2\n", "side two");
      runGit(repo, state, ["checkout", "main"]);
      const mainOne = commitFile(repo, state, "main.txt", "m1\n", "main one");
      runGit(repo, state, ["merge", "--no-ff", "side", "-m", "merge side"]);
      const mergeCommit = runGit(repo, state, ["rev-parse", "HEAD"]);

      expect(addRecord(state, repo, ["--base", base]).exitCode).toBe(0);
      const commits = storedCommits(records);
      expect(commits).toEqual([mergeCommit, mainOne]);
      expect(commits).not.toContain(sideOne);
      expect(commits).not.toContain(sideTwo);
    });
  });

  test("no base, no git repository, non-ancestor base, unborn HEAD and detached HEAD each record unknown, not []", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const base = commitFile(repo, state, "a.txt", "1\n", "first");
      expect(addRecord(state, repo).exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");
      expect(storedCommits(records)).not.toEqual([]);

      rmSync(records, { recursive: true, force: true });
      const plain = join(state, "plain-folder");
      mkdirSync(plain, { recursive: true });
      expect(addRecord(state, plain, ["--base", base]).exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");
      expect(storedCommits(records)).not.toEqual([]);

      rmSync(records, { recursive: true, force: true });
      runGit(repo, state, ["checkout", "-b", "other"]);
      const nonAncestor = commitFile(
        repo,
        state,
        "other.txt",
        "o\n",
        "other branch",
      );
      runGit(repo, state, ["checkout", "main"]);
      commitFile(repo, state, "main.txt", "m\n", "main advance");
      expect(addRecord(state, repo, ["--base", nonAncestor]).exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");
      expect(storedCommits(records)).not.toEqual([]);

      rmSync(records, { recursive: true, force: true });
      runGit(repo, state, ["checkout", "--detach", "HEAD"]);
      expect(addRecord(state, repo, ["--base", base]).exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");
      expect(storedCommits(records)).not.toEqual([]);

      rmSync(records, { recursive: true, force: true });
      const unborn = join(state, "unborn-repo");
      initRepo(unborn, state);
      expect(addRecord(state, unborn, ["--base", base]).exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");
      expect(storedCommits(records)).not.toEqual([]);
    });
  });

  test("short SHA base expands to full SHA; unknown base and ambiguous short SHA are refused and write nothing", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const shas = fastImportLinear(repo, state, 600);
      const base = shas[shas.length - 3];
      const expected = [shas[shas.length - 1], shas[shas.length - 2]];
      if (base === undefined) throw new Error("Missing base commit.");
      const shortBase = base.slice(0, 12);

      expect(addRecord(state, repo, ["--base", shortBase]).exitCode).toBe(0);
      expect(storedCommits(records)).toEqual(expected);

      rmSync(records, { recursive: true, force: true });
      const unknownBase = addRecord(state, repo, ["--base", "deadbeefdead"]);
      expect(unknownBase).toMatchObject({
        exitCode: 3,
        envelope: {
          message: matching(
            /deadbeefdead could not be resolved to a commit.*Repair: /,
          ),
          result: {
            causeCode: "DOMAIN_REPORT_BASE_INVALID",
            repairAction: matching(/^Repair: /),
          },
        },
      });
      expect(
        String(Reflect.get(Object(unknownBase.envelope), "message")),
      ).not.toMatch(/ambiguous/i);
      expect(entriesIn(records)).toEqual([]);

      let pool = shas;
      let ambiguous = findAmbiguousPrefix(pool);
      if (ambiguous === null) {
        pool = fastImportLinear(repo, state, 1200);
        ambiguous = findAmbiguousPrefix(pool);
      }
      if (ambiguous === null)
        throw new Error("Could not construct an ambiguous 4-char SHA prefix.");

      const ambiguousResult = addRecord(state, repo, ["--base", ambiguous]);
      expect(ambiguousResult).toMatchObject({
        exitCode: 3,
        envelope: {
          message: matching(new RegExp(`${ambiguous} is ambiguous.*Repair: `)),
          result: {
            causeCode: "DOMAIN_REPORT_BASE_INVALID",
            repairAction: matching(/^Repair: /),
          },
        },
      });
      expect(
        String(Reflect.get(Object(ambiguousResult.envelope), "message")),
      ).not.toContain("could not be resolved");
      expect(entriesIn(records)).toEqual([]);
    });
  });

  test("--base beats NATHANVALE_SKILLS_BASE, and NATHANVALE_SKILLS_BASE works when --base is absent", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const c1 = commitFile(repo, state, "a.txt", "1\n", "one");
      const c2 = commitFile(repo, state, "a.txt", "2\n", "two");
      const c3 = commitFile(repo, state, "a.txt", "3\n", "three");

      expect(
        addRecord(state, repo, [], { NATHANVALE_SKILLS_BASE: c1 }).exitCode,
      ).toBe(0);
      expect(storedCommits(records)).toEqual([c3, c2]);

      rmSync(records, { recursive: true, force: true });
      expect(
        addRecord(state, repo, ["--base", c2], { NATHANVALE_SKILLS_BASE: c1 })
          .exitCode,
      ).toBe(0);
      expect(storedCommits(records)).toEqual([c3]);
    });
  });

  test("a dirty working tree stamps the same commits as a clean one", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const c1 = commitFile(repo, state, "a.txt", "1\n", "one");
      const c2 = commitFile(repo, state, "a.txt", "2\n", "two");

      expect(addRecord(state, repo, ["--base", c1]).exitCode).toBe(0);
      const cleanCommits = storedCommits(records);

      rmSync(records, { recursive: true, force: true });
      writeFileSync(join(repo, "a.txt"), "dirty tracked change\n");
      writeFileSync(join(repo, "untracked.txt"), "untracked file\n");
      expect(addRecord(state, repo, ["--base", c1]).exitCode).toBe(0);
      expect(storedCommits(records)).toEqual(cleanCommits);
      expect(cleanCommits).toEqual([c2]);
    });
  });

  test("a stamped record exceeding 16 KiB is refused with the size cause and writes nothing", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const shas = fastImportLinear(repo, state, 380);
      const base = shas[0];
      if (base === undefined) throw new Error("Missing first commit.");
      const oversized = addRecord(state, repo, ["--base", base]);
      expect(oversized).toMatchObject({
        exitCode: 3,
        envelope: {
          message: matching(/16384.*Repair: /),
          result: {
            causeCode: "DOMAIN_REPORT_NOTE_TOO_LONG",
            repairAction: matching(/^Repair: /),
          },
        },
      });
      expect(entriesIn(records)).toEqual([]);
    });
  });

  test("inherited GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE and GIT_COMMON_DIR do not redirect commit stamping", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const a1 = commitFile(repo, state, "a.txt", "a1\n", "a first");
      const a2 = commitFile(repo, state, "a.txt", "a2\n", "a second");

      const otherRepo = join(state, "other-repo");
      initRepo(otherRepo, state);
      const b1 = commitFile(otherRepo, state, "b.txt", "b1\n", "b first");
      const b2 = commitFile(otherRepo, state, "b.txt", "b2\n", "b second");
      expect(b1).not.toBe(a1);
      expect(b2).not.toBe(a2);

      const ran = addRecord(state, repo, ["--base", a1], {
        GIT_DIR: join(otherRepo, ".git"),
        GIT_WORK_TREE: otherRepo,
        GIT_INDEX_FILE: join(otherRepo, ".git", "index"),
        GIT_COMMON_DIR: join(otherRepo, ".git"),
      });
      expect(ran.exitCode).toBe(0);
      expect(storedCommits(records)).toEqual([a2]);
    });
  });

  test("generated random histories with random merges match an independent first-parent walk", () => {
    let seed = 20261205;
    const nextInt = (max: number): number => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed % max;
    };

    for (let trial = 0; trial < 8; trial += 1) {
      inHarness(({ state, repo, records }) => {
        initRepo(repo, state);
        const firstParents: string[] = [];
        const base = commitFile(repo, state, "main.txt", "0\n", "init");
        firstParents.push(base);

        const steps = 4 + nextInt(8);
        for (let step = 1; step <= steps; step += 1) {
          if (nextInt(3) === 0) {
            const branch = `side-${String(step)}`;
            runGit(repo, state, ["checkout", "-b", branch]);
            const sideCount = 1 + nextInt(3);
            for (let s = 1; s <= sideCount; s += 1) {
              commitFile(
                repo,
                state,
                `${branch}.txt`,
                `${String(step)}-${String(s)}\n`,
                `${branch}-${String(s)}`,
              );
            }
            runGit(repo, state, ["checkout", "main"]);
            if (nextInt(2) === 0) {
              const mainStep = commitFile(
                repo,
                state,
                "main.txt",
                `m-${String(step)}\n`,
                `main-${String(step)}`,
              );
              firstParents.push(mainStep);
            }
            runGit(repo, state, [
              "merge",
              "--no-ff",
              branch,
              "-m",
              `merge-${branch}`,
            ]);
            firstParents.push(runGit(repo, state, ["rev-parse", "HEAD"]));
          } else {
            const mainStep = commitFile(
              repo,
              state,
              "main.txt",
              `step-${String(step)}\n`,
              `step-${String(step)}`,
            );
            firstParents.push(mainStep);
          }
        }

        const pickIndex = nextInt(firstParents.length);
        const pickedBase = firstParents[pickIndex];
        if (pickedBase === undefined) throw new Error("Missing picked base.");
        const expected = firstParents.slice(pickIndex + 1).toReversed();

        expect(addRecord(state, repo, ["--base", pickedBase]).exitCode).toBe(0);
        expect(storedCommits(records)).toEqual(expected);
      });
    }
  });
});
