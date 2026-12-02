import { toolEnv } from "@repo/test-support";
import { expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { delimiter, join } from "node:path";
import { envelopeOf, runSkills } from "./support/skills-process.ts";
import { turboFixture } from "./support/turbo-fixture.ts";

setDefaultTimeout(300_000);

const noisyLine = "noisy success line";
const failureLine = "planted failure";

function withFixture(testScript: string, run: (root: string) => void): void {
  const root = turboFixture("tasks-run-", testScript);
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function tasksRun(root: string, json: boolean, path?: string) {
  return runSkills(
    ["tasks", "run", "test", "--root", root, ...(json ? ["--json"] : [])],
    toolEnv(path === undefined ? {} : { PATH: path }),
  );
}

test("a failing task is refused, and the plain refusal names the task, a log file holding the failure, the failure output and a repair", () => {
  withFixture(
    `echo ${noisyLine} && echo ${failureLine} 1>&2 && exit 1`,
    (root) => {
      const plain = tasksRun(root, false);
      const logFile =
        / \(log: (\S+turbo-test\.log)\)/.exec(plain.stderr)?.[1] ?? "";
      expect({
        exitCode: plain.exitCode,
        stdout: plain.stdout,
        named: plain.stderr.includes("failed: fixture#test (log: "),
        showsFailure: plain.stderr.includes(failureLine),
        repair: /Repair: read each failed task's log file/.test(plain.stderr),
        cause: plain.stderr.endsWith("[DOMAIN_TASKS_FAILED]\n"),
        logExists: existsSync(logFile),
      }).toEqual({
        exitCode: 3,
        stdout: "",
        named: true,
        showsFailure: true,
        repair: true,
        cause: true,
        logExists: true,
      });
      expect(readFileSync(logFile, "utf8")).toContain(failureLine);
      const json = tasksRun(root, true);
      expect(json.exitCode).toBe(3);
      expect(envelopeOf(json)).toMatchObject({
        result: {
          commandIdentity: "skills.tasks.run",
          causeCode: "DOMAIN_TASKS_FAILED",
          data: {
            failed: [{ packageName: "fixture", task: "test", logFile }],
          },
        },
      });
    },
  );
});

test("a passing run keeps task output out of the agent's view and reports the totals", () => {
  withFixture(`echo ${noisyLine}`, (root) => {
    const ran = tasksRun(root, false);
    expect({
      exitCode: ran.exitCode,
      noisy: ran.stdout.includes(noisyLine),
      passed: ran.stdout.startsWith("turbo run test passed: Tasks:"),
      stderr: ran.stderr,
    }).toEqual({ exitCode: 0, noisy: false, passed: true, stderr: "" });
  });
});

test("a missing turbo binary is refused with an install repair", () => {
  withFixture(`echo ${noisyLine}`, (root) => {
    rmSync(join(root, "node_modules", ".bin", "turbo"));
    const ran = tasksRun(root, false);
    expect({ exitCode: ran.exitCode, stdout: ran.stdout }).toEqual({
      exitCode: 3,
      stdout: "",
    });
    expect(ran.stderr).toEndWith(
      "does not exist. Repair: run bun install --frozen-lockfile in the repository root, then run the same tasks again. [DOMAIN_PROGRAM_MISSING]\n",
    );
  });
});

function cachedTasks(stdout: string): number | undefined {
  const cached = /Cached: (\d+) cached/.exec(stdout)?.[1];
  return cached === undefined ? undefined : Number(cached);
}

test("a PATH-hashing task replays from cache when bun run has prepended this repository's node_modules/.bin folders, and misses when a real tool folder is added or a user's own package bin folder leads", () => {
  withFixture(`echo ${noisyLine}`, (root) => {
    const shellPath = toolEnv().PATH ?? "";
    const bunRunPath = [
      join(root, "pkgs", "fixture", "node_modules", ".bin"),
      join(root, "node_modules", ".bin"),
      join(root, "..", "node_modules", ".bin"),
      shellPath,
    ].join(delimiter);
    const userPackageBin = [
      join(root, "..", "elsewhere", "node_modules", ".bin"),
      shellPath,
    ].join(delimiter);
    const runs = [
      shellPath,
      bunRunPath,
      [shellPath, join(root, "tools")].join(delimiter),
      userPackageBin,
    ].map((path) => tasksRun(root, false, path));
    expect({
      exitCodes: runs.map((run) => run.exitCode),
      cached: runs.map((run) => cachedTasks(run.stdout)),
    }).toEqual({ exitCodes: [0, 0, 0, 0], cached: [0, 1, 0, 0] });
  });
});
