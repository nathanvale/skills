import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { entriesIn, matching } from "@repo/use-records/testing";
import {
  addRecord,
  binWithOnlyGit,
  commitFile,
  expectBaseRefused,
  fastImportLinear,
  findAmbiguousPrefix,
  inHarness,
  initRepo,
  runGit,
  scrubbedGitVariableCases,
  scrubbedVariableEnv,
  storedCommits,
} from "./git-harness.ts";

setDefaultTimeout(60_000);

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

  test("no base, no git repository, non-ancestor base and unborn HEAD each record unknown, not []", () => {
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
      const mainAdvance = commitFile(
        repo,
        state,
        "main.txt",
        "m\n",
        "main advance",
      );
      expect(addRecord(state, repo, ["--base", nonAncestor]).exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");
      expect(storedCommits(records)).not.toEqual([]);

      rmSync(records, { recursive: true, force: true });
      const unborn = join(state, "unborn-repo");
      initRepo(unborn, state);
      expect(addRecord(state, unborn, ["--base", base]).exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");
      expect(storedCommits(records)).not.toEqual([]);

      rmSync(records, { recursive: true, force: true });
      runGit(repo, state, ["checkout", "--detach", "HEAD"]);
      expect(addRecord(state, repo, ["--base", base]).exitCode).toBe(0);
      expect(storedCommits(records)).toEqual([mainAdvance]);
    });
  });

  test("short SHA base expands to full SHA; unknown well-formed bases record unknown; ambiguous short SHA is refused naming its source", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const shas = fastImportLinear(repo, state, 600);
      const base = shas[shas.length - 3];
      const expected = [shas[shas.length - 1], shas[shas.length - 2]];
      if (base === undefined) throw new Error("Missing base commit.");
      const shortBase = base.slice(0, 12);

      expect(addRecord(state, repo, ["--base", shortBase]).exitCode).toBe(0);
      expect(storedCommits(records)).toEqual(expected);

      const missingFullSha = "f".repeat(40);
      rmSync(records, { recursive: true, force: true });
      expect(
        addRecord(state, repo, [], { NATHANVALE_SKILLS_BASE: missingFullSha })
          .exitCode,
      ).toBe(0);
      expect(storedCommits(records)).toBe("unknown");

      rmSync(records, { recursive: true, force: true });
      expect(addRecord(state, repo, ["--base", missingFullSha]).exitCode).toBe(
        0,
      );
      expect(storedCommits(records)).toBe("unknown");

      rmSync(records, { recursive: true, force: true });
      expect(addRecord(state, repo, ["--base", "deadbeefdead"]).exitCode).toBe(
        0,
      );
      expect(storedCommits(records)).toBe("unknown");

      rmSync(records, { recursive: true, force: true });
      let pool = shas;
      let ambiguous = findAmbiguousPrefix(pool);
      if (ambiguous === null) {
        pool = fastImportLinear(repo, state, 1200);
        ambiguous = findAmbiguousPrefix(pool);
      }
      if (ambiguous === null)
        throw new Error("Could not construct an ambiguous 4-char SHA prefix.");

      expectBaseRefused(
        addRecord(state, repo, ["--base", ambiguous]),
        "--base",
        records,
        "ambiguous",
        ambiguous,
      );
      expectBaseRefused(
        addRecord(state, repo, [], { NATHANVALE_SKILLS_BASE: ambiguous }),
        "NATHANVALE_SKILLS_BASE",
        records,
        "ambiguous",
        ambiguous,
      );
    });
  });

  test("malformed bases and non-commit objects are refused naming their source and write nothing", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const c1 = commitFile(repo, state, "a.txt", "1\n", "one");
      const c2 = commitFile(repo, state, "a.txt", "2\n", "two");
      const treeSha = runGit(repo, state, ["rev-parse", "HEAD^{tree}"]);
      const blobSha = runGit(repo, state, ["rev-parse", "HEAD:a.txt"]);

      const flagCases: readonly (readonly string[])[] = [
        ["--base=-x"],
        ["--base", `${c1}..${c2}`],
        ["--base", ":/one"],
        ["--base", `${c1} extra`],
        ["--base", treeSha],
        ["--base", blobSha],
      ];
      for (const extraArgs of flagCases) {
        expectBaseRefused(
          addRecord(state, repo, extraArgs),
          "--base",
          records,
          "malformed",
        );
      }

      const envCases = [
        "-x",
        `${c1}..${c2}`,
        ":/one",
        `${c1} extra`,
        treeSha,
        blobSha,
      ];
      for (const badEnvBase of envCases) {
        expectBaseRefused(
          addRecord(state, repo, [], { NATHANVALE_SKILLS_BASE: badEnvBase }),
          "NATHANVALE_SKILLS_BASE",
          records,
          "malformed",
        );
      }
    });
  });

  test("tags, branches and relative refs like HEAD~2 continue to resolve and stamp commits", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      commitFile(repo, state, "a.txt", "1\n", "one");
      runGit(repo, state, ["tag", "v1"]);
      runGit(repo, state, ["branch", "start"]);
      const c2 = commitFile(repo, state, "a.txt", "2\n", "two");
      const c3 = commitFile(repo, state, "a.txt", "3\n", "three");

      for (const ref of ["v1", "start", "HEAD~2"]) {
        rmSync(records, { recursive: true, force: true });
        expect(addRecord(state, repo, ["--base", ref]).exitCode).toBe(0);
        expect(storedCommits(records)).toEqual([c3, c2]);
      }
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

  test("inherited GIT_ALTERNATE_OBJECT_DIRECTORIES and GIT_OBJECT_DIRECTORY cannot stamp commits from another object store", () => {
    inHarness(({ state, repo, records }) => {
      const otherRepo = join(state, "other-objects-repo");
      initRepo(otherRepo, state);
      const b1 = commitFile(otherRepo, state, "b.txt", "b1\n", "b first");
      const b2 = commitFile(otherRepo, state, "b.txt", "b2\n", "b second");
      const otherObjects = join(otherRepo, ".git", "objects");
      const otherTree = runGit(otherRepo, state, ["rev-parse", "HEAD^{tree}"]);

      initRepo(repo, state);
      const c3 = runGit(
        repo,
        state,
        ["commit-tree", otherTree, "-p", b2, "-m", "c third"],
        undefined,
        { GIT_ALTERNATE_OBJECT_DIRECTORIES: otherObjects },
      );
      runGit(repo, state, ["update-ref", "refs/heads/main", c3]);

      const withAlternates = addRecord(state, repo, ["--base", b1], {
        GIT_ALTERNATE_OBJECT_DIRECTORIES: otherObjects,
      });
      expect(withAlternates.exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");

      rmSync(records, { recursive: true, force: true });
      const refOnlyRepo = join(state, "ref-only-repo");
      initRepo(refOnlyRepo, state);
      writeFileSync(
        join(refOnlyRepo, ".git", "refs", "heads", "main"),
        `${b2}\n`,
      );
      const withObjectDir = addRecord(state, refOnlyRepo, ["--base", b1], {
        GIT_OBJECT_DIRECTORY: otherObjects,
      });
      expect(withObjectDir.exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");
    });
  });

  test.each(scrubbedGitVariableCases)(
    "inherited %s alone cannot redirect or hide cwd repository commits",
    (variable) => {
      inHarness(({ state, repo, records }) => {
        initRepo(repo, state);
        const a1 = commitFile(repo, state, "a.txt", "a1\n", "a first");
        const a2 = commitFile(repo, state, "a.txt", "a2\n", "a second");
        const sub = join(repo, "sub");
        mkdirSync(sub, { recursive: true });

        const otherRepo = join(state, "other-var-repo");
        initRepo(otherRepo, state);
        commitFile(otherRepo, state, "b.txt", "b1\n", "b first");
        commitFile(otherRepo, state, "b.txt", "b2\n", "b second");

        const ran = addRecord(
          state,
          sub,
          ["--base", a1],
          scrubbedVariableEnv(variable, repo, otherRepo),
        );
        expect(ran.exitCode).toBe(0);
        expect(storedCommits(records)).toEqual([a2]);
      });
    },
  );

  test("replace refs do not rewrite stamped commits", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const a1 = commitFile(repo, state, "a.txt", "a1\n", "a first");
      const a2 = commitFile(repo, state, "a.txt", "a2\n", "a second");
      const a3 = commitFile(repo, state, "a.txt", "a3\n", "a third");
      runGit(repo, state, ["replace", a3, a1]);

      const ran = addRecord(state, repo, ["--base", a1]);
      expect(ran.exitCode).toBe(0);
      expect(storedCommits(records)).toEqual([a3, a2]);
    });
  });

  test("PATH holding git without env never runs git unscrubbed and records unknown", () => {
    inHarness(({ state, repo, records }) => {
      initRepo(repo, state);
      const a1 = commitFile(repo, state, "a.txt", "a1\n", "a first");
      commitFile(repo, state, "a.txt", "a2\n", "a second");

      const otherRepo = join(state, "other-no-env-repo");
      initRepo(otherRepo, state);
      const b1 = commitFile(otherRepo, state, "b.txt", "b1\n", "b first");
      commitFile(otherRepo, state, "b.txt", "b2\n", "b second");

      const binOnlyGit = binWithOnlyGit(state);
      const withOtherGitDir = addRecord(state, repo, ["--base", b1], {
        PATH: binOnlyGit,
        GIT_DIR: join(otherRepo, ".git"),
      });
      expect(withOtherGitDir.exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");

      rmSync(records, { recursive: true, force: true });
      const withCwdBase = addRecord(state, repo, ["--base", a1], {
        PATH: binOnlyGit,
      });
      expect(withCwdBase.exitCode).toBe(0);
      expect(storedCommits(records)).toBe("unknown");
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
