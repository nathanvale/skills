import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  parseRuleLedger,
  ruleIdsIn,
  ruleLedgerProblems,
} from "@repo/use-records";
import {
  baseEnv,
  envelopeOf,
  recordsIn,
  runCli,
  switchEnv,
  testSkillPackage,
} from "@repo/use-records/testing";

const skillDir = join(import.meta.dir, "..");
const cli = join(skillDir, "dist", "cli.mjs");

testSkillPackage(skillDir, {
  counts: { decide: 8, check: 50, row: 26 },
  taskKind: "spawn",
});

test("bun-design bundled CLI writes a record with recording on and skips with SUCCESS_RECORDING_OFF when off", () => {
  const root = testFolder("skills-rt-67-bun-switch-");
  const stateOn = join(root, "state-on");
  const stateOff = join(root, "state-off");
  mkdirSync(stateOn, { recursive: true });
  mkdirSync(stateOff, { recursive: true });
  try {
    const args = [
      "report",
      "add",
      "--mode",
      "steer",
      "--task-kind",
      "files-and-streams",
      "--rule",
      "check.bun-write-for-durable-journal",
      "--file",
      "SKILL.md",
      "--outcome",
      "clean",
      "--pushback",
      "none",
      "--json",
    ];

    const ranOn = runCli(cli, args, {
      cwd: stateOn,
      env: { ...switchEnv(stateOn), NATHANVALE_SKILLS_RECORDING: "on" },
    });
    expect({
      exitCode: ranOn.exitCode,
      envelope: envelopeOf(ranOn),
    }).toMatchObject({
      exitCode: 0,
      envelope: { result: { causeCode: "SUCCESS_UNCHANGED" } },
    });
    expect(
      recordsIn(join(stateOn, "bun-design", "records")).map(
        (file) => file.body,
      ),
    ).toMatchObject([
      {
        format: 2,
        kind: "build",
        skill: "bun-design",
        mode: "steer",
        taskKind: "files-and-streams",
        rulesUsed: ["check.bun-write-for-durable-journal"],
        filesOpened: ["SKILL.md"],
        outcome: { kind: "clean" },
        pushback: "none",
      },
    ]);

    const ranOff = runCli(cli, args, {
      cwd: stateOff,
      env: { ...switchEnv(stateOff), NATHANVALE_SKILLS_RECORDING: "off" },
    });
    expect({
      exitCode: ranOff.exitCode,
      envelope: envelopeOf(ranOff),
    }).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          causeCode: "SUCCESS_RECORDING_OFF",
          data: {
            outcome: "skipped",
            cause: "SUCCESS_RECORDING_OFF",
          },
        },
      },
    });
    expect(recordsIn(join(stateOff, "bun-design", "records"))).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("bun-design bundled CLI records review and fix findings including --skill none", () => {
  const root = testFolder("skills-rt-67-bun-findings-");
  const state = join(root, "state");
  const repo = join(root, "repo");
  mkdirSync(state, { recursive: true });
  mkdirSync(repo, { recursive: true });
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
      join(repo, "journal.ts"),
      "const path = 'state.json';\nawait Bun.write(path, '{}');\n",
    );
    git(["add", "journal.ts"]);
    git(["commit", "-m", "introduce non-durable write"]);
    const commitA = git(["rev-parse", "HEAD"]);

    writeFileSync(
      join(repo, "journal.ts"),
      "const path = 'state.json';\nconst fixed = true;\n",
    );
    git(["add", "journal.ts"]);
    git(["commit", "-m", "fix durable write"]);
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
        "Outside bun-design.",
        "--finding",
        "https://github.com/example/widgets/pull/3#r1",
        "--expected",
        "Durable write.",
        "--actual",
        "Non-durable write.",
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
        file: "journal.ts",
        line: 2,
        introducedBy: commitA,
        fixedIn: commitC,
      },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("dropping the rule id from any single rule line in bun-design is detected by ruleLedgerProblems", () => {
  const ruleFiles = ["SKILL.md", "review-checklist.md", "situations.md"];
  const contents = ruleFiles.map((file) =>
    readFileSync(join(skillDir, file), "utf8"),
  );
  const ledger = parseRuleLedger(
    JSON.parse(readFileSync(join(skillDir, "rule-ledger.json"), "utf8")),
  );
  if (!ledger.ok) throw new Error(ledger.reason);

  const allIds = contents.flatMap((text) => ruleIdsIn(text));
  expect(ruleLedgerProblems(allIds, ledger.value)).toEqual([]);
  expect(allIds.length).toBe(84);

  for (const [fileIndex, text] of contents.entries()) {
    const lines = text.split("\n");
    for (const [lineIndex, line] of lines.entries()) {
      const idsOnLine = ruleIdsIn(line);
      if (idsOnLine.length === 0) continue;
      const [id] = idsOnLine;
      if (id === undefined) continue;
      const mutatedLines = lines.with(
        lineIndex,
        line.replace(`\`${id}\` `, ""),
      );
      const mutatedIds = contents.flatMap((content, idx) =>
        ruleIdsIn(idx === fileIndex ? mutatedLines.join("\n") : content),
      );
      expect(ruleLedgerProblems(mutatedIds, ledger.value)).toContainEqual({
        kind: "silently-removed",
        id,
      });
    }
  }
});
