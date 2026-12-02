import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { repositoryRoot, testFolder } from "@repo/test-support";
import { runCli } from "./support/run-cli.ts";

setDefaultTimeout(120_000);

const pinnedFallow = join(repositoryRoot(), "node_modules", ".bin", "fallow");
const healthFile = "recorded-hits/fallow-health.json";

const smallFunction =
  "export function grow(a: number): number {\n  if (a > 1) return 1;\n  return 2;\n}\n";
const largerFunction =
  "export function grow(a: number): number {\n  if (a > 1) return 1;\n  if (a > 2) return 3;\n  if (a > 3) return 4;\n  return 2;\n}\n";

function recordedHits(identity: string, approved?: string): string {
  const entry =
    approved === undefined ? { count: 1 } : { count: 1, approved: approved };
  return `${JSON.stringify(
    {
      kind: "health",
      identity_finding_counts: {
        [identity]: { complexity_moderate: entry },
      },
      runtime_coverage_findings: [],
      target_keys: [],
    },
    null,
    2,
  )}\n`;
}

function programOnPath(name: string): string {
  const found = Bun.which(name);
  if (found === null) throw new Error(`${name} is not on PATH.`);
  return found;
}

function git(root: string, ...args: string[]): string {
  const ran = Bun.spawnSync(["git", "-C", root, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (ran.exitCode !== 0)
    throw new Error(`git ${args.join(" ")}: ${ran.stderr.toString()}`);
  return ran.stdout.toString().trim();
}

function write(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function commitAll(root: string, message: string): string {
  git(root, "add", "--all");
  git(
    root,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.invalid",
    "commit",
    "--quiet",
    "--no-verify",
    "-m",
    message,
  );
  return git(root, "rev-parse", "HEAD");
}

function withRecordedBase(run: (root: string, base: string) => void): void {
  const root = testFolder("recorded-size-");
  try {
    git(root, "init", "--quiet", "--initial-branch=main");
    write(root, ".fallowrc.json", "{}\n");
    write(root, "src/a.ts", smallFunction);
    write(root, healthFile, recordedHits("src/a.ts\0grow"));
    run(root, commitAll(root, "base"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function check(root: string, base: string, ...extra: string[]) {
  return runCli([
    "recorded-size",
    "check",
    "--root",
    root,
    "--base",
    base,
    "--fallow",
    pinnedFallow,
    ...extra,
  ]);
}

test("recorded-size check passes when the recorded function keeps its size", () => {
  withRecordedBase((root, base) => {
    write(root, "README.md", "prose\n");
    commitAll(root, "prose");
    expect(check(root, base)).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          data: { base, head: "HEAD", recordedIdentities: 1 },
        },
      },
    });
  });
});

test("recorded-size check refuses a recorded function that grows without a new approved reason", () => {
  withRecordedBase((root, base) => {
    write(root, "src/a.ts", largerFunction);
    commitAll(root, "grow");
    const ran = check(root, base);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_RECORDED_SIZE_GREW" } },
    });
    expect(ran.message).toContain(
      `${healthFile}: src/a.ts function grow grew from ${base} to HEAD: function lines 4 to 6, cyclomatic complexity 2 to 4`,
    );
    expect(ran.message).toMatch(/Repair: shrink grow in src\/a\.ts.*\.$/);
  });
});

test("recorded-size check passes a grown function whose entry gains a new approved reason", () => {
  withRecordedBase((root, base) => {
    write(root, "src/a.ts", largerFunction);
    write(root, healthFile, recordedHits("src/a.ts\0grow", "PR 1: reason"));
    commitAll(root, "grow with approval");
    expect(check(root, base)).toMatchObject({
      exitCode: 0,
      body: { result: { causeCode: "SUCCESS_UNCHANGED" } },
    });
  });
});

test("recorded-size check follows a renamed file to its grown function", () => {
  withRecordedBase((root, base) => {
    git(root, "mv", "src/a.ts", "src/b.ts");
    write(root, "src/b.ts", largerFunction);
    commitAll(root, "rename and grow");
    const ran = check(root, base);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_RECORDED_SIZE_GREW" } },
    });
    expect(ran.message).toContain(
      "src/a.ts function grow (renamed to src/b.ts) grew",
    );
  });
});

test("recorded-size check refuses an eslint suppression count that grows", () => {
  withRecordedBase((root, base) => {
    write(
      root,
      "recorded-hits/eslint-suppressions.json",
      `${JSON.stringify({ "src/a.ts": { "no-console": { count: 2 } } })}\n`,
    );
    commitAll(root, "suppress");
    const ran = check(root, base);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: {
        result: {
          causeCode: "DOMAIN_RECORDED_SIZE_GREW",
          data: {
            grown: [
              `recorded-hits/eslint-suppressions.json: src/a.ts rule no-console suppression count grew from 0 at ${base} to 2 at HEAD. Repair: fix the lint error and remove the suppression, or make a reviewed change that gives its entry in recorded-hits/eslint-suppressions.json a new "approved" field naming the ticket or pull request and its reason.`,
            ],
          },
        },
      },
    });
  });
});

test("recorded-size check refuses an unknown flag and a missing base as usage", () => {
  withRecordedBase((root, base) => {
    expect(check(root, base, "--colour", "red")).toMatchObject({
      exitCode: 2,
      body: { result: { causeCode: "USAGE_INVALID_INVOCATION" } },
    });
    expect(runCli(["recorded-size", "check", "--root", root])).toMatchObject({
      exitCode: 2,
      body: { result: { causeCode: "USAGE_INVALID_INVOCATION" } },
    });
  });
});

test("recorded-size check refuses a base revision git cannot resolve", () => {
  withRecordedBase((root) => {
    const ran = check(root, "origin/missing");
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_RECORDED_SIZE_GIT_FAILED" } },
    });
    expect(ran.message).toContain(
      "Repair: fetch origin/missing with full history, then run this check again.",
    );
  });
});

test("recorded-size check refuses a recorded hits file that is not JSON", () => {
  withRecordedBase((root, base) => {
    write(root, healthFile, "{ not json\n");
    commitAll(root, "break");
    const ran = check(root, base);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_RECORDED_SIZE_FILE_INVALID" } },
    });
    expect(ran.message).toContain(`${healthFile} at HEAD is not valid JSON`);
  });
});

test("recorded-size check refuses base settings that are not valid syntax", () => {
  withRecordedBase((root) => {
    write(root, ".fallowrc.json", "{ broken\n");
    const base = commitAll(root, "break settings");
    const ran = check(root, base);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_RECORDED_SIZE_SETTINGS_INVALID" } },
    });
    expect(ran.message).toContain(
      `.fallowrc.json at ${base} is not valid settings syntax`,
    );
  });
});

test("recorded-size check refuses base settings that extend a file outside the repository", () => {
  withRecordedBase((root) => {
    write(root, ".fallowrc.json", '{ "extends": "../outside.json" }\n');
    const base = commitAll(root, "extend outside");
    expect(check(root, base)).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_RECORDED_SIZE_SETTINGS_INVALID" } },
    });
  });
});

test("recorded-size check refuses a fallow that exits non-zero", () => {
  withRecordedBase((root, base) => {
    const ran = runCli([
      "recorded-size",
      "check",
      "--root",
      root,
      "--base",
      base,
      "--fallow",
      programOnPath("false"),
    ]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_RECORDED_SIZE_FALLOW_FAILED" } },
    });
    expect(ran.message).toContain("Repair:");
  });
});

test("recorded-size check refuses a fallow path that holds no program", () => {
  withRecordedBase((root, base) => {
    const ran = runCli([
      "recorded-size",
      "check",
      "--root",
      root,
      "--base",
      base,
      "--fallow",
      join(root, "no-fallow"),
    ]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_PROGRAM_MISSING" } },
    });
    expect(ran.message).toContain("Repair: run bun install --frozen-lockfile");
  });
});
