import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  baseEnv,
  envelopeOf,
  matching,
  recordsIn,
  runCli,
  testSkillPackage,
} from "@repo/use-records/testing";

const skillDir = join(import.meta.dir, "..");
const skillFile = join(skillDir, "SKILL.md");
const vendoredSkillFile = join(
  import.meta.dir,
  "fixtures",
  "mattpocock-codebase-design-SKILL.md",
);
const licenseFile = join(skillDir, "LICENSE");

const reportStepBlock =
  /\n\n<!-- BEGIN:skills-blocks-report-step -->\n[\s\S]*?\n<!-- END:skills-blocks-report-step -->\n$/;
const ruleIdPrefix = /^(- |\d+\. )`check\.[a-z][a-z0-9-]*` /gm;

function stripRecordingAdditions(markdown: string): string {
  return markdown.replace(reportStepBlock, "\n").replace(ruleIdPrefix, "$1");
}

testSkillPackage(skillDir, {
  counts: { decide: 0, check: 10, row: 0 },
  taskKind: "interface-design",
  layout: "single",
});

test("codebase-design SKILL.md equals the vendored Matt Pocock copy byte for byte after stripping rule ids and the Report step", () => {
  const ours = readFileSync(skillFile, "utf8");
  const vendored = readFileSync(vendoredSkillFile, "utf8");
  expect(stripRecordingAdditions(ours)).toBe(vendored);
});

test("changing any single word of Matt Pocock's text breaks byte-for-byte equality across generated positions", () => {
  const ours = readFileSync(skillFile, "utf8");
  const vendored = readFileSync(vendoredSkillFile, "utf8");
  const words = [...ours.matchAll(/\b[A-Za-z]{4,}\b/g)].filter((match) => {
    const start = match.index;
    const before = ours.slice(Math.max(0, start - 20), start);
    const after = ours.slice(start, start + match[0].length + 20);
    return (
      !before.includes("check.") &&
      !before.includes("skills-blocks-report-step") &&
      !after.includes("skills-blocks-report-step") &&
      !before.includes("**Report.**") &&
      !after.includes("report.md")
    );
  });
  expect(words.length).toBeGreaterThanOrEqual(25);
  const step = Math.floor(words.length / 25);
  for (let sample = 0; sample < 25; sample += 1) {
    const match = words[sample * step];
    if (match === undefined) throw new Error("Expected word match.");
    const start = match.index;
    const mutated = `${ours.slice(0, start)}${match[0]}X${ours.slice(start + match[0].length)}`;
    expect(stripRecordingAdditions(mutated)).not.toBe(vendored);
  }
});

test("codebase-design ships Matt Pocock's MIT notice in LICENSE", () => {
  expect(existsSync(licenseFile)).toBe(true);
  const license = readFileSync(licenseFile, "utf8");
  expect(license).toContain("MIT License");
  expect(license).toContain("Copyright (c) 2026 Matt Pocock");
  expect(license).toContain(
    "Permission is hereby granted, free of charge, to any person obtaining a copy",
  );
});

test("codebase-design bundled CLI writes a record with recording on and returns SUCCESS_RECORDING_OFF with recording off", () => {
  const state = testFolder("skills-rt-68-r1-cli-");
  const cli = join(skillDir, "dist", "cli.mjs");
  try {
    const onRun = runCli(
      cli,
      [
        "report",
        "add",
        "--mode",
        "steer",
        "--task-kind",
        "interface-design",
        "--rule",
        "check.deletion-test",
        "--file",
        "SKILL.md",
        "--outcome",
        "clean",
        "--pushback",
        "none",
        "--json",
      ],
      {
        cwd: state,
        env: {
          ...baseEnv(state),
          NATHANVALE_SKILLS_RECORDING: "on",
          CLAUDE_CODE_SESSION_ID: "codebase-design-test-1",
        },
      },
    );
    expect({
      exitCode: onRun.exitCode,
      envelope: envelopeOf(onRun),
    }).toMatchObject({
      exitCode: 0,
      envelope: { result: { causeCode: "SUCCESS_UNCHANGED" } },
    });
    expect(
      recordsIn(join(state, "codebase-design", "records")).map(
        (file) => file.body,
      ),
    ).toEqual([
      {
        format: 2,
        kind: "build",
        time: matching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
        session: { kind: "known", id: "codebase-design-test-1" },
        skill: "codebase-design",
        mode: "steer",
        taskKind: "interface-design",
        rulesUsed: ["check.deletion-test"],
        filesOpened: ["SKILL.md"],
        outcome: { kind: "clean" },
        pushback: "none",
        repository: { kind: "unknown" },
        commits: "unknown",
        note: "",
      },
    ]);

    const offState = testFolder("skills-rt-68-r1-off-");
    try {
      const offRun = runCli(
        cli,
        [
          "report",
          "add",
          "--mode",
          "steer",
          "--task-kind",
          "interface-design",
          "--rule",
          "check.deletion-test",
          "--outcome",
          "clean",
          "--pushback",
          "none",
          "--json",
        ],
        {
          cwd: offState,
          env: {
            ...baseEnv(offState),
            NATHANVALE_SKILLS_RECORDING: "off",
          },
        },
      );
      expect({
        exitCode: offRun.exitCode,
        envelope: envelopeOf(offRun),
      }).toMatchObject({
        exitCode: 0,
        envelope: {
          result: {
            causeCode: "SUCCESS_RECORDING_OFF",
          },
        },
      });
      expect(recordsIn(join(offState, "codebase-design", "records"))).toEqual(
        [],
      );
    } finally {
      rmSync(offState, { recursive: true, force: true });
    }
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
});
