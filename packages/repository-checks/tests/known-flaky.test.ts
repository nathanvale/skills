import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder } from "@repo/test-support";
import type { TestCaseRun } from "@repo/known-flaky";
import { junitTestRuns } from "@repo/known-flaky";

setDefaultTimeout(60_000);

const testRun = join(
  repositoryRoot(),
  "packages",
  "test-support",
  "bin",
  "test-run",
);
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const nameCharacters = [..."ab Z9<>&\"'-_.>é😀"];
const outcomes = ["passed", "failed", "skipped"] as const;

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("\n", "&#10;");
}

type Generated = { readonly xml: string; readonly expected: TestCaseRun[] };

function generatedReport(random: () => number): Generated {
  const index = (length: number) => Math.floor(random() * length);
  const pickCharacter = () =>
    nameCharacters[index(nameCharacters.length)] ?? "a";
  const pickOutcome = () => outcomes[index(outcomes.length)] ?? "passed";
  const name = () =>
    Array.from({ length: 1 + Math.floor(random() * 8) }, () =>
      pickCharacter(),
    ).join("");
  const expected: TestCaseRun[] = [];
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  lines.push('<testsuites name="bun test" tests="0">');
  for (let fileIndex = 0; fileIndex < 1 + random() * 3; fileIndex += 1) {
    const file = `tests/${name()}.test.ts`;
    lines.push(
      `<testsuite name="${escapeXml(file)}" file="${escapeXml(file)}">`,
    );
    const depth = Math.floor(random() * 3);
    const suites = Array.from({ length: depth }, name);
    for (const suite of suites)
      lines.push(`<testsuite name="${escapeXml(suite)}" tests="1">`);
    for (let caseIndex = 0; caseIndex < random() * 4; caseIndex += 1) {
      const test = name();
      const outcome = pickOutcome();
      const open = `<testcase name="${escapeXml(test)}" classname="ignored" file="${escapeXml(file)}" line="1"`;
      if (outcome === "passed") lines.push(`${open} />`);
      else if (outcome === "skipped")
        lines.push(`${open}>`, '<skipped message="TODO" />', "</testcase>");
      else
        lines.push(
          `${open}>`,
          `<failure type="AssertionError" message="${escapeXml("Expected: <x>\n")}">${escapeXml("at <anonymous> (a.ts:1:2)\n")}</failure>`,
          "</testcase>",
        );
      expected.push({ file, name: [...suites, test].join(" > "), outcome });
    }
    lines.push(...suites.map(() => "</testsuite>"));
    lines.push("</testsuite>");
  }
  lines.push("</testsuites>");
  return { xml: lines.join("\n"), expected };
}

describe("junitTestRuns reads Bun's JUnit report", () => {
  test("recovers every generated test case's file, suite path, name and outcome across 300 seeded reports", () => {
    let checked = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const generated = generatedReport(seededRandom(seed));
      expect(junitTestRuns(generated.xml)).toEqual(generated.expected);
      checked += generated.expected.length;
    }
    expect(checked).toBeGreaterThan(300);
  });
});

type LabelFixture = { readonly demo: string; readonly report: string };

function labelFixture(listedTestPasses: boolean): LabelFixture {
  const root = testFolder("known-flaky-");
  folders.push(root);
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "fixture", workspaces: ["packages/*"] }),
  );
  mkdirSync(join(root, "recorded-hits"));
  writeFileSync(
    join(root, "recorded-hits", "flaky-tests.json"),
    JSON.stringify({
      tests: [
        {
          package: "@repo/demo",
          file: "tests/a.test.ts",
          name: "group > listed flake",
          reason: "races the clock",
        },
        {
          package: "@repo/other",
          file: "tests/a.test.ts",
          name: "group > unlisted failure",
          reason: "another package",
        },
      ],
    }),
  );
  const demo = join(root, "packages", "demo");
  mkdirSync(join(demo, "tests"), { recursive: true });
  writeFileSync(
    join(demo, "package.json"),
    JSON.stringify({ name: "@repo/demo", scripts: { test: "test-run tests" } }),
  );
  writeFileSync(
    join(demo, "tests", "a.test.ts"),
    [
      'import { describe, expect, test } from "bun:test";',
      'describe("group", () => {',
      `  test("listed flake", () => { expect(${String(listedTestPasses)}).toBe(true); });`,
      '  test("unlisted failure", () => { expect(1).toBe(2); });',
      "});",
      "",
    ].join("\n"),
  );
  return { demo, report: join(root, "ci-junit.xml") };
}

function runTests(demo: string, extra: readonly string[] = []) {
  const ran = Bun.spawnSync([process.execPath, testRun, "tests", ...extra], {
    cwd: demo,
    env: { ...process.env, CI: "false" },
    stdout: "pipe",
    stderr: "pipe",
    timeout: 45_000,
  });
  return { exitCode: ran.exitCode, stderr: ran.stderr.toString() };
}

const listedLabel =
  "Known-flaky test: tests/a.test.ts > group > listed flake failed, and recorded-hits/flaky-tests.json lists it as known-flaky (reason: races the clock).";

describe("test-run labels a failure of a known-flaky test", () => {
  test("names the flaky-tests file for a listed failure and leaves an unlisted failure unlabelled", () => {
    const ran = runTests(labelFixture(false).demo);
    expect(ran.exitCode).toBe(1);
    expect(ran.stderr).toContain(listedLabel);
    expect(ran.stderr).toContain("Repair: fix the test's root cause");
    expect(ran.stderr).not.toContain("unlisted failure failed, and");
  });

  test("prints no label when the listed test passes", () => {
    const ran = runTests(labelFixture(true).demo);
    expect(ran.exitCode).toBe(1);
    expect(ran.stderr).not.toContain("Known-flaky test:");
  });

  test("reads the JUnit report the caller already asked for, as CI does", () => {
    const fixture = labelFixture(false);
    const ran = runTests(fixture.demo, [
      "--reporter=junit",
      `--reporter-outfile=${fixture.report}`,
    ]);
    expect(ran.stderr).toContain(listedLabel);
  });
});
