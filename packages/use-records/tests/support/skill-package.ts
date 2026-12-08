import { expect, test } from "bun:test";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  parseRuleLedger,
  ruleIdsIn,
  ruleLedgerProblems,
  ruleLedgerReport,
} from "../../src/index.ts";
import {
  baseEnv,
  envelopeOf,
  matching,
  recordsIn,
  runCli,
} from "./report-cli.ts";

type RuleCounts = {
  readonly decide: number;
  readonly check: number;
  readonly row: number;
};

type SkillLayout = "modes" | "single";

type SkillPackage = {
  readonly counts: RuleCounts;
  readonly taskKind: string;
  readonly layout?: SkillLayout;
};

const modeRuleFiles = ["SKILL.md", "review-checklist.md", "situations.md"];
const singleRuleFiles = ["SKILL.md"];

function idsByFamily(ids: readonly string[]): RuleCounts {
  const count = (family: string): number =>
    ids.filter((id) => id.startsWith(`${family}.`)).length;
  return { decide: count("decide"), check: count("check"), row: count("row") };
}

function activeIds(folder: string): readonly string[] {
  const ledger = parseRuleLedger(
    JSON.parse(readFileSync(join(folder, "rule-ledger.json"), "utf8")),
  );
  if (!ledger.ok) throw new Error(ledger.reason);
  return ledger.value.active;
}

function portableCopy(folder: string, into: string): string {
  const copy = join(into, basename(folder));
  cpSync(folder, copy, {
    recursive: true,
    filter: (path) =>
      !relative(folder, path).split(sep).includes("node_modules"),
  });
  return join(copy, "dist", "cli.mjs");
}

const modeHeadings = [
  ["## Steer (default)", "steer"],
  ["## Review", "review"],
  ["## Teach", "teach"],
] as const;

function modeEndings(skillText: string): readonly string[] {
  const lines = skillText.split("\n");
  const headings = lines.flatMap((line, index) =>
    line.startsWith("## ") ? [index] : [],
  );
  return modeHeadings.map(([heading]) => {
    const start = lines.indexOf(heading);
    const end = headings.find((index) => index > start) ?? lines.length;
    return (
      lines
        .slice(start, end)
        .filter((line) => line.trim() !== "")
        .at(-1) ?? ""
    );
  });
}

function shippedFiles(folder: string): readonly string[] {
  const rootFiles = readdirSync(folder).filter((entry) =>
    entry.endsWith(".md"),
  );
  const lessonsFolder = join(folder, "lessons");
  const lessonFiles = existsSync(lessonsFolder)
    ? readdirSync(lessonsFolder)
        .filter((entry) => entry.endsWith(".html") || entry.endsWith(".md"))
        .map((entry) => `lessons/${entry}`)
    : [];
  return [...rootFiles, ...lessonFiles].toSorted();
}

function runSteerClean(
  cli: string,
  state: string,
  taskKind: string,
  extra: readonly string[],
) {
  return runCli(
    cli,
    [
      "report",
      "add",
      "--mode",
      "steer",
      "--task-kind",
      taskKind,
      "--outcome",
      "clean",
      "--pushback",
      "none",
      ...extra,
      "--json",
    ],
    { cwd: state, env: baseEnv(state) },
  );
}

function expectRecorded(ran: ReturnType<typeof runCli>): void {
  expect({
    exitCode: ran.exitCode,
    envelope: envelopeOf(ran),
  }).toMatchObject({
    exitCode: 0,
    envelope: { result: { causeCode: "SUCCESS_UNCHANGED" } },
  });
}

function checkShippedFilesAccepted(
  folder: string,
  name: string,
  taskKind: string,
): void {
  const shipped = shippedFiles(folder);
  const state = testFolder(`files-${name}-`);
  try {
    const cli = join(folder, "dist", "cli.mjs");
    const ran = runSteerClean(
      cli,
      state,
      taskKind,
      shipped.flatMap((file) => ["--file", file]),
    );
    expectRecorded(ran);
    expect(
      recordsIn(join(state, name, "records")).map((file) => file.body),
    ).toMatchObject([{ filesOpened: shipped }]);

    const bad = runSteerClean(cli, state, taskKind, [
      "--file",
      "not-a-skill-file.md",
    ]);
    expect({
      exitCode: bad.exitCode,
      envelope: envelopeOf(bad),
    }).toMatchObject({
      exitCode: 3,
      envelope: {
        message: matching(
          new RegExp(`^--file not-a-skill-file\\.md must be one of: .*`),
        ),
        result: { causeCode: "DOMAIN_REPORT_INPUT_INVALID" },
      },
    });
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}

function lastNonEmptyLine(text: string): string {
  return (
    text
      .split("\n")
      .filter((line) => line.trim() !== "")
      .at(-1) ?? ""
  );
}

export function testSkillPackage(folder: string, skill: SkillPackage): void {
  const name = basename(folder);
  const layout = skill.layout ?? "modes";
  const filesForRules = layout === "single" ? singleRuleFiles : modeRuleFiles;

  if (layout === "single") {
    test(`${name}: SKILL.md ends with its Report step block`, () => {
      expect(
        lastNonEmptyLine(readFileSync(join(folder, "SKILL.md"), "utf8")),
      ).toBe("<!-- END:skills-blocks-report-step -->");
    });
  } else {
    test(`${name}: every mode ends with its Report step block`, () => {
      expect(
        modeEndings(readFileSync(join(folder, "SKILL.md"), "utf8")),
      ).toEqual(
        modeHeadings.map(
          ([, mode]) => `<!-- END:skills-blocks-report-step@${mode} -->`,
        ),
      );
    });
  }

  test(`${name}: every rule line carries one active id from rule-ledger.json`, () => {
    const found = filesForRules.flatMap((file) =>
      ruleIdsIn(readFileSync(join(folder, file), "utf8")),
    );
    const ledger = parseRuleLedger(
      JSON.parse(readFileSync(join(folder, "rule-ledger.json"), "utf8")),
    );
    if (!ledger.ok) throw new Error(ledger.reason);
    expect(
      ruleLedgerReport(
        ruleLedgerProblems(found, ledger.value),
        `${folder}/rule-ledger.json`,
      ),
    ).toBe("");
    expect(idsByFamily(found)).toEqual(skill.counts);
  });

  test(`${name}: report add --file lists every shipped skill file and lesson`, () => {
    checkShippedFilesAccepted(folder, name, skill.taskKind);
  });

  test(`${name}: a copy without node_modules records one use from an unrelated folder`, () => {
    const sterile = testFolder(`portable-${name}-`);
    const elsewhere = testFolder("unrelated-cwd-");
    const state = testFolder("state-");
    try {
      const cli = portableCopy(folder, sterile);
      const [rule] = activeIds(folder);
      const ran = runCli(
        cli,
        [
          "report",
          "add",
          "--mode",
          "review",
          "--task-kind",
          skill.taskKind,
          "--rule",
          rule ?? "",
          "--outcome",
          "clean",
          "--pushback",
          "disagreed",
          "--json",
        ],
        {
          cwd: elsewhere,
          env: { ...baseEnv(state), CLAUDE_CODE_SESSION_ID: "portable-1" },
        },
      );
      expectRecorded(ran);
      expect(
        recordsIn(join(state, name, "records")).map((file) => file.body),
      ).toEqual([
        {
          format: 2,
          kind: "build",
          time: matching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
          session: { kind: "known", id: "portable-1" },
          skill: name,
          mode: "review",
          taskKind: skill.taskKind,
          rulesUsed: [rule],
          filesOpened: [],
          outcome: { kind: "clean" },
          pushback: "disagreed",
          repository: { kind: "unknown" },
          commits: "unknown",
          note: "",
        },
      ]);
    } finally {
      for (const path of [sterile, elsewhere, state])
        rmSync(path, { recursive: true, force: true });
    }
  });

  test(`${name}: an undefined rule id is refused with the list of valid ids, and nothing is written`, () => {
    const state = testFolder("state-");
    try {
      const ran = runSteerClean(
        join(folder, "dist", "cli.mjs"),
        state,
        skill.taskKind,
        ["--rule", "decide.never-defined"],
      );
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: 2,
        envelope: {
          message: `The option --rule must be one of: ${[...activeIds(folder), "none"].join(", ")}.`,
          result: {
            causeCode: "USAGE_INVALID_INVOCATION",
            repairAction:
              "Correct the invocation using this command's discovery.",
          },
        },
      });
      expect(recordsIn(join(state, name, "records"))).toEqual([]);
    } finally {
      rmSync(state, { recursive: true, force: true });
    }
  });
}
