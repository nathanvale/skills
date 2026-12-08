import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync } from "node:fs";
import { entriesIn, matching } from "@repo/use-records/testing";
import {
  baseFixArgs,
  baseReviewFindingArgs,
  buildBugHistory,
  inTrial,
  runReport,
  singleRecord,
} from "./findings-harness.ts";
import { commitFile, runGit } from "./git-harness.ts";

setDefaultTimeout(60_000);

const undeclaredStampedOptions: readonly (readonly [string, string])[] = [
  ["--commits", "a".repeat(40)],
  ["--reviewed", "a".repeat(40)],
  ["--fixed-in", "a".repeat(40)],
  ["--time", "2026-12-05T00:00:00.000Z"],
  ["--session", "manual-session"],
];

describe("report add refuses stamped fields and invalid skill/rule none combinations", () => {
  test.each(undeclaredStampedOptions)(
    "typed stamped option %s is refused naming the option and writes nothing",
    (option, value) => {
      inTrial(({ state, repo, records }) => {
        buildBugHistory(repo, state);
        const variants: readonly (readonly string[])[] = [
          ["--kind", "review", option, value],
          [...baseReviewFindingArgs, option, value],
          [...baseFixArgs, option, value],
        ];
        for (const args of variants) {
          const ran = runReport(state, repo, args);
          expect(ran).toMatchObject({
            exitCode: 2,
            envelope: {
              message: matching(new RegExp(option)),
              result: { causeCode: "USAGE_INVALID_INVOCATION" },
            },
          });
          expect(entriesIn(records)).toEqual([]);
        }
      });
    },
  );

  test("--file and --line on a fix finding and --introduced-by on non-fix records are refused naming the option", () => {
    inTrial(({ state, repo, records }) => {
      const { commitA } = buildBugHistory(repo, state);
      const cases: readonly (readonly [string, readonly string[]])[] = [
        ["--file", [...baseFixArgs, "--file", "src/app.ts"]],
        ["--line", [...baseFixArgs, "--line", "2"]],
        ["--introduced-by", ["--kind", "review", "--introduced-by", commitA]],
        [
          "--introduced-by",
          [...baseReviewFindingArgs, "--introduced-by", commitA],
        ],
        [
          "--introduced-by",
          [
            "--mode",
            "steer",
            "--task-kind",
            "durable-state",
            "--outcome",
            "clean",
            "--pushback",
            "none",
            "--introduced-by",
            commitA,
          ],
        ],
      ];
      for (const [option, args] of cases) {
        const ran = runReport(state, repo, args);
        expect(ran).toMatchObject({
          exitCode: 3,
          envelope: {
            message: matching(new RegExp(option)),
            result: { causeCode: "DOMAIN_REPORT_STAMPED_FIELD" },
          },
        });
        expect(entriesIn(records)).toEqual([]);
      }
    });
  });

  test("skill none with rule none writes under <root>/none/records on fix findings and is refused everywhere else", () => {
    inTrial(({ state, repo, records, noneRecords }) => {
      const { commitA, commitC } = buildBugHistory(repo, state);
      const noneFix = runReport(state, repo, [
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
        "Business logic bug outside all design skills.",
        "--finding",
        "https://github.com/example/widgets/pull/1#discussion_r2",
        "--expected",
        "Total includes tax.",
        "--actual",
        "Total omitted tax.",
      ]);
      expect(noneFix.exitCode).toBe(0);
      expect(singleRecord(noneRecords)).toMatchObject({
        format: 2,
        kind: "finding",
        source: "fix",
        skill: "none",
        rule: "none",
        introducedBy: commitA,
        fixedIn: commitC,
      });
      expect(entriesIn(records)).toEqual([]);

      rmSync(noneRecords, { recursive: true, force: true });
      const badNoneCases: readonly (readonly [string, readonly string[]])[] = [
        ["--skill", [...baseReviewFindingArgs, "--skill", "none"]],
        [
          "--rule",
          [
            "--kind",
            "finding",
            "--source",
            "review",
            "--priority",
            "P0",
            "--rule",
            "none",
            "--gap",
            "missing-rule",
            "--why",
            "No skill.",
            "--file",
            "src/app.ts",
            "--line",
            "2",
          ],
        ],
        [
          "--skill",
          [
            "--mode",
            "steer",
            "--task-kind",
            "durable-state",
            "--outcome",
            "clean",
            "--pushback",
            "none",
            "--skill",
            "none",
          ],
        ],
        [
          "--rule",
          [
            "--mode",
            "steer",
            "--task-kind",
            "durable-state",
            "--rule",
            "none",
            "--outcome",
            "clean",
            "--pushback",
            "none",
          ],
        ],
        ["--skill", ["--kind", "review", "--skill", "none"]],
        ["--rule", [...baseFixArgs, "--skill", "none"]],
        [
          "--rule",
          [
            "--kind",
            "finding",
            "--source",
            "fix",
            "--priority",
            "P1",
            "--rule",
            "none",
            "--gap",
            "missing-rule",
            "--why",
            "Real skill with rule none.",
            "--finding",
            "https://github.com/example/widgets/pull/1#r3",
            "--expected",
            "Expected.",
            "--actual",
            "Actual.",
          ],
        ],
      ];
      for (const [fieldName, args] of badNoneCases) {
        const refused = runReport(state, repo, args);
        expect(refused).toMatchObject({
          exitCode: 3,
          envelope: {
            message: matching(new RegExp(fieldName)),
            result: { causeCode: "DOMAIN_REPORT_INPUT_INVALID" },
          },
        });
        expect(entriesIn(records)).toEqual([]);
        expect(entriesIn(noneRecords)).toEqual([]);
      }
    });
  });

  test("malformed --introduced-by values are refused naming --introduced-by with nothing written while absent well-formed SHAs write unknown", () => {
    const malformedIntroducedByCases: readonly (readonly [string, string])[] = [
      ["non-hex characters", "xyz!"],
      ["rev expression", "HEAD~1"],
      ["branch name", "feature-branch"],
      ["main branch", "main"],
      ["3-character hex", "abc"],
      ["41-character hex", "a".repeat(41)],
    ];

    inTrial(({ state, repo, records }) => {
      const { commitA } = buildBugHistory(repo, state);
      runGit(repo, state, ["branch", "feature-branch", commitA]);

      for (const [, badValue] of malformedIntroducedByCases) {
        const refused = runReport(state, repo, [
          ...baseFixArgs,
          "--introduced-by",
          badValue,
        ]);
        expect(refused).toMatchObject({
          exitCode: 3,
          envelope: {
            message: matching(/--introduced-by/),
            result: { causeCode: "DOMAIN_REPORT_INTRODUCED_BY_INVALID" },
          },
        });
        expect(entriesIn(records)).toEqual([]);
      }

      const commitD = commitFile(
        repo,
        state,
        "src/app.ts",
        "const ok = 1;\nconst bug = false;\nconst tail = 3;\nconst added = 4;\n",
        "commit D add-only fix",
      );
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

      rmSync(records, { recursive: true, force: true });
      const uppercaseShort = runReport(state, repo, [
        ...baseFixArgs,
        "--introduced-by",
        commitA.slice(0, 8).toUpperCase(),
      ]);
      expect(uppercaseShort.exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        introducedBy: commitA,
        fixedIn: commitD,
      });
    });
  });

  test("fix finding refuses --introduced-by when git blame finds the introducing commit, records blame without it, and allows it on an add-only fix", () => {
    inTrial(({ state, repo, records }) => {
      const { commitA, commitB, commitC } = buildBugHistory(repo, state);

      for (const candidate of [
        commitB,
        commitA,
        commitA.slice(0, 8),
        commitC,
        "f".repeat(40),
      ]) {
        const refused = runReport(state, repo, [
          ...baseFixArgs,
          "--introduced-by",
          candidate,
        ]);
        expect(refused).toMatchObject({
          exitCode: 3,
          envelope: {
            message: matching(
              /--introduced-by.*Repair: .*blame.*drop --introduced-by/i,
            ),
            result: { causeCode: "DOMAIN_REPORT_STAMPED_FIELD" },
          },
        });
        expect(entriesIn(records)).toEqual([]);
      }

      const blamed = runReport(state, repo, baseFixArgs);
      expect(blamed.exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        file: "src/app.ts",
        line: 2,
        fixedIn: commitC,
        introducedBy: commitA,
      });

      rmSync(records, { recursive: true, force: true });
      const commitD = commitFile(
        repo,
        state,
        "src/app.ts",
        "const ok = 1;\nconst bug = false;\nconst tail = 3;\nconst added = 4;\n",
        "commit D add-only fix",
      );
      const addOnlyExplicit = runReport(state, repo, [
        ...baseFixArgs,
        "--introduced-by",
        commitA,
      ]);
      expect(addOnlyExplicit.exitCode).toBe(0);
      expect(singleRecord(records)).toMatchObject({
        file: "src/app.ts",
        line: 4,
        fixedIn: commitD,
        introducedBy: commitA,
      });
    });
  });
});
