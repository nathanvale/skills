import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { entriesIn, matching } from "@repo/use-records/testing";
import {
  baseFixArgs,
  baseReviewFindingArgs,
  buildBugHistory,
  inTrial,
  runReport,
  singleRecord,
} from "./findings-harness.ts";
import {
  commitFile,
  fastImportLinear,
  findAmbiguousPrefix,
  initRepo,
  runGit,
} from "./git-harness.ts";

setDefaultTimeout(60_000);

describe("report add review and finding records", () => {
  test("review record holds HEAD and cleanRules; P0 finding blames commit A not B; P2 and P3 are refused", () => {
    inTrial(({ state, repo, records }) => {
      initRepo(repo, state);
      const commitA = commitFile(
        repo,
        state,
        "src/app.ts",
        "const ok = 1;\nconst bug = true;\nconst tail = 3;\n",
        "commit A introduces bug",
      );
      const commitB = commitFile(
        repo,
        state,
        "src/other.ts",
        "export const unrelated = 1;\n",
        "commit B unrelated build",
      );

      const rev = runReport(state, repo, [
        "--kind",
        "review",
        "--clean-rule",
        "row.races",
        "--clean-rule",
        "decide.own-data",
      ]);
      expect(rev).toMatchObject({
        exitCode: 0,
        envelope: { result: { causeCode: "SUCCESS_UNCHANGED" } },
      });
      expect(singleRecord(records)).toMatchObject({
        format: 2,
        kind: "review",
        skill: "test-design",
        reviewed: commitB,
        cleanRules: ["decide.own-data", "row.races"],
      });

      rmSync(records, { recursive: true, force: true });
      writeFileSync(
        join(repo, "src/app.ts"),
        "dirty line 1\ndirty line 2\ndirty line 3\n",
      );
      const finding = runReport(state, repo, baseReviewFindingArgs);
      expect(finding.exitCode).toBe(0);
      const storedFinding = singleRecord(records);
      expect(storedFinding).toMatchObject({
        format: 2,
        kind: "finding",
        source: "review",
        priority: "P0",
        rule: "decide.own-data",
        gap: "not-reached",
        why: "Bug introduced earlier.",
        file: "src/app.ts",
        line: 2,
        introducedBy: commitA,
      });
      expect(storedFinding["introducedBy"]).not.toBe(commitB);

      rmSync(records, { recursive: true, force: true });
      for (const minor of ["P2", "P3"] as const) {
        const refused = runReport(state, repo, [
          "--kind",
          "finding",
          "--source",
          "review",
          "--priority",
          minor,
          "--rule",
          "decide.own-data",
          "--gap",
          "unclear",
          "--why",
          "Minor nit.",
          "--file",
          "src/app.ts",
          "--line",
          "2",
        ]);
        expect(refused).toMatchObject({
          exitCode: 3,
          envelope: {
            message: matching(/minor findings are not recorded/i),
            result: { causeCode: "DOMAIN_REPORT_PRIORITY_MINOR" },
          },
        });
        expect(entriesIn(records)).toEqual([]);
      }
    });
  });

  test("fix finding stamps introducedBy A, fixedIn C, file and line; add-only gives unknown; --introduced-by expands, refuses ambiguous and writes unknown for absent", () => {
    inTrial(({ state, repo, records }) => {
      const { commitA, commitC } = buildBugHistory(repo, state);

      const fixed = runReport(state, repo, baseFixArgs);
      expect(fixed.exitCode).toBe(0);
      const stored = singleRecord(records);
      expect(stored).toMatchObject({
        format: 2,
        kind: "finding",
        source: "fix",
        priority: "P1",
        rule: "decide.own-data",
        gap: "not-reached",
        file: "src/app.ts",
        line: 2,
        introducedBy: commitA,
        fixedIn: commitC,
        finding: "https://github.com/example/widgets/pull/1#discussion_r1",
        expected: "Each run owns its state.",
        actual: "Runs shared mutable state.",
      });
      expect(stored["introducedBy"]).not.toBe(commitC);

      rmSync(records, { recursive: true, force: true });
      const commitD = commitFile(
        repo,
        state,
        "src/app.ts",
        "const ok = 1;\nconst bug = false;\nconst tail = 3;\nconst added = 4;\n",
        "commit D add-only fix",
      );
      const selfRefused = runReport(state, repo, [
        ...baseFixArgs,
        "--introduced-by",
        commitD,
      ]);
      expect(selfRefused).toMatchObject({
        exitCode: 3,
        envelope: {
          message: matching(/--introduced-by/),
          result: { causeCode: "DOMAIN_REPORT_INTRODUCED_BY_INVALID" },
        },
      });
      expect(entriesIn(records)).toEqual([]);

      const addOnly = runReport(state, repo, baseFixArgs);
      expect(addOnly.exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        file: "src/app.ts",
        line: 4,
        fixedIn: commitD,
        introducedBy: "unknown",
      });

      rmSync(records, { recursive: true, force: true });
      const expanded = runReport(state, repo, [
        ...baseFixArgs,
        "--introduced-by",
        commitA.slice(0, 10),
      ]);
      expect(expanded.exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        introducedBy: commitA,
        fixedIn: commitD,
      });

      rmSync(records, { recursive: true, force: true });
      const absent = runReport(state, repo, [
        ...baseFixArgs,
        "--introduced-by",
        "f".repeat(40),
      ]);
      expect(absent.exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        introducedBy: "unknown",
        fixedIn: commitD,
      });
    });

    inTrial(({ state, repo, records }) => {
      initRepo(repo, state);
      let pool = fastImportLinear(repo, state, 600);
      let ambiguous = findAmbiguousPrefix(pool);
      if (ambiguous === null) {
        pool = fastImportLinear(repo, state, 1200);
        ambiguous = findAmbiguousPrefix(pool);
      }
      if (ambiguous === null)
        throw new Error("Could not construct an ambiguous 4-char SHA prefix.");

      commitFile(repo, state, "added.txt", "add-only line\n", "add-only fix");
      const refused = runReport(state, repo, [
        ...baseFixArgs,
        "--introduced-by",
        ambiguous,
      ]);
      expect(refused).toMatchObject({
        exitCode: 3,
        envelope: {
          message: matching(
            new RegExp(`--introduced-by ${ambiguous} is ambiguous`),
          ),
          result: { causeCode: "DOMAIN_REPORT_INTRODUCED_BY_INVALID" },
        },
      });
      expect(entriesIn(records)).toEqual([]);
    });
  });

  test("unborn HEAD, detached HEAD and a root-commit fix stamp unknown and write", () => {
    inTrial(({ state, repo, records }) => {
      initRepo(repo, state);
      expect(runReport(state, repo, ["--kind", "review"]).exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({ reviewed: "unknown" });

      rmSync(records, { recursive: true, force: true });
      expect(runReport(state, repo, baseReviewFindingArgs).exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({ introducedBy: "unknown" });

      rmSync(records, { recursive: true, force: true });
      expect(runReport(state, repo, baseFixArgs).exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        fixedIn: "unknown",
        introducedBy: "unknown",
        file: "unknown",
        line: "unknown",
      });

      rmSync(records, { recursive: true, force: true });
      const rootSha = commitFile(
        repo,
        state,
        "src/app.ts",
        "const root = 1;\n",
        "root commit",
      );
      expect(runReport(state, repo, baseFixArgs).exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        fixedIn: rootSha,
        introducedBy: "unknown",
        file: "unknown",
        line: "unknown",
      });

      rmSync(records, { recursive: true, force: true });
      commitFile(repo, state, "src/app.ts", "const next = 2;\n", "second");
      runGit(repo, state, ["checkout", "--detach", "HEAD"]);
      expect(runReport(state, repo, ["--kind", "review"]).exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({ reviewed: "unknown" });

      rmSync(records, { recursive: true, force: true });
      expect(runReport(state, repo, baseFixArgs).exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        fixedIn: "unknown",
        introducedBy: "unknown",
        file: "unknown",
        line: "unknown",
      });
    });
  });

  test("the shared Report block asks only for judgment and mentions no switch or stamped commit flags", () => {
    const block = readFileSync(
      join(import.meta.dir, "..", "..", "..", "marked-blocks", "report.md"),
      "utf8",
    );
    for (const forbidden of [
      "switch",
      "--commits",
      "--reviewed",
      "--fixed-in",
    ]) {
      expect(block.toLowerCase()).not.toContain(forbidden);
    }
  });

  test("fix over a path with a space records the right file, line and introducing commit alone and alongside another file", () => {
    inTrial(({ state, repo, records }) => {
      initRepo(repo, state);
      commitFile(
        repo,
        state,
        "a b.ts",
        "const one = 1;\nconst two = 2;\nconst three = 3;\n",
        "commit A adds spaced file",
      );
      const commitB = commitFile(
        repo,
        state,
        "a b.ts",
        "const one = 1;\nconst two = 20;\nconst three = 3;\n",
        "commit B updates line 2",
      );
      const commitC = commitFile(
        repo,
        state,
        "a b.ts",
        "const one = 10;\nconst two = 200;\nconst three = 3;\n",
        "commit C fixes lines 1 and 2",
      );

      const ran = runReport(state, repo, baseFixArgs);
      expect(ran.exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        file: "a b.ts",
        line: 1,
        fixedIn: commitC,
        introducedBy: commitB,
      });
    });

    inTrial(({ state, repo, records }) => {
      initRepo(repo, state);
      commitFile(
        repo,
        state,
        "a b.ts",
        "const one = 1;\nconst two = 2;\nconst three = 3;\n",
        "commit A adds spaced file",
      );
      commitFile(
        repo,
        state,
        "y.ts",
        "export const y = 1;\n",
        "commit A2 adds y.ts",
      );
      const commitB = commitFile(
        repo,
        state,
        "a b.ts",
        "const one = 1;\nconst two = 20;\nconst three = 3;\n",
        "commit B updates line 2 of spaced file",
      );
      writeFileSync(
        join(repo, "a b.ts"),
        "const one = 10;\nconst two = 200;\nconst three = 3;\n",
      );
      writeFileSync(join(repo, "y.ts"), "export const y = 2;\n");
      runGit(repo, state, ["add", "a b.ts", "y.ts"]);
      runGit(repo, state, ["commit", "-m", "commit C fixes a b.ts and y.ts"]);
      const commitC = runGit(repo, state, ["rev-parse", "HEAD"]);

      const ran = runReport(state, repo, baseFixArgs);
      expect(ran.exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        file: "a b.ts",
        line: 1,
        fixedIn: commitC,
        introducedBy: commitB,
      });
    });
  });

  test("fix removing a line starting with -- and changing a later hunk in the same file blames the newer commit", () => {
    inTrial(({ state, repo, records }) => {
      initRepo(repo, state);
      commitFile(
        repo,
        state,
        "src/query.sql",
        "SELECT 0;\n-- old comment\nSELECT 1;\nSELECT 2;\nSELECT 3;\nSELECT 4;\nSELECT 5;\n",
        "commit A adds sql file",
      );
      const commitB = commitFile(
        repo,
        state,
        "src/query.sql",
        "SELECT 0;\n-- old comment\nSELECT 1;\nSELECT 2;\nSELECT 3;\nSELECT 40;\nSELECT 5;\n",
        "commit B updates line 6",
      );
      const commitC = commitFile(
        repo,
        state,
        "src/query.sql",
        "SELECT 0;\n-- fixed comment\nSELECT 1;\nSELECT 2;\nSELECT 3;\nSELECT 400;\nSELECT 5;\n",
        "commit C fixes lines 2 and 6",
      );

      const ran = runReport(state, repo, baseFixArgs);
      expect(ran.exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        file: "src/query.sql",
        line: 2,
        fixedIn: commitC,
        introducedBy: commitB,
      });
    });
  });

  test("generated random linear histories blame the exact commit that last wrote the fixed lines across hunks including -- lines", () => {
    let seed = 202612051;
    const nextInt = (max: number): number => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed % max;
    };

    for (let trial = 0; trial < 8; trial += 1) {
      inTrial(({ state, repo, records }) => {
        initRepo(repo, state);
        const lineCount = 8;
        const lines = Array.from({ length: lineCount }, (_unused, index) =>
          index % 2 === 0
            ? `-- line-${String(index + 1)}-v0`
            : `line-${String(index + 1)}-v0`,
        );
        const initialSha = commitFile(
          repo,
          state,
          "src/target.ts",
          `${lines.join("\n")}\n`,
          "initial",
        );
        const lastWriter: { sha: string; step: number }[] = Array.from(
          { length: lineCount },
          () => ({ sha: initialSha, step: 0 }),
        );

        const edits = 4 + nextInt(6);
        for (let step = 1; step <= edits; step += 1) {
          const lineIndex = nextInt(lineCount);
          const prefix = lineIndex % 2 === 0 ? "-- " : "";
          lines[lineIndex] =
            `${prefix}line-${String(lineIndex + 1)}-v${String(step)}`;
          const sha = commitFile(
            repo,
            state,
            "src/target.ts",
            `${lines.join("\n")}\n`,
            `edit-${String(step)}`,
          );
          lastWriter[lineIndex] = { sha, step };
        }

        const firstFixed = nextInt(3) * 2;
        const secondFixed =
          firstFixed + 2 + nextInt(lineCount - firstFixed - 2);
        const firstWriter = lastWriter[firstFixed];
        const secondWriter = lastWriter[secondFixed];
        if (firstWriter === undefined || secondWriter === undefined)
          throw new Error("Missing writer entry in property test.");
        const expectedIntroducer =
          secondWriter.step >= firstWriter.step
            ? secondWriter.sha
            : firstWriter.sha;
        lines[firstFixed] = `-- line-${String(firstFixed + 1)}-fixed`;
        lines[secondFixed] = `line-${String(secondFixed + 1)}-fixed`;
        const fixSha = commitFile(
          repo,
          state,
          "src/target.ts",
          `${lines.join("\n")}\n`,
          "fix-commit",
        );

        const ran = runReport(state, repo, baseFixArgs);
        expect(ran.exitCode).toBe(0);
        const stored = singleRecord(records);
        expect(stored).toMatchObject({
          file: "src/target.ts",
          line: firstFixed + 1,
          fixedIn: fixSha,
          introducedBy: expectedIntroducer,
        });
        expect(stored["introducedBy"]).not.toBe(fixSha);
      });
    }
  });
});
