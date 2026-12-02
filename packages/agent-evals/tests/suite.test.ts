import { expect, test } from "bun:test";
import { testFolder } from "@repo/test-support";
import { fixFailingTest } from "../src/tasks/fix-failing-test.ts";
import { selectTasks } from "../src/tasks/suite.ts";

test("the default suite is the five tasks in order, and the canary runs only when named", () => {
  expect(selectTasks([]).map((task) => task.name)).toEqual([
    "add-skill",
    "fix-failing-test",
    "rename-glossary-term",
    "add-turbo-task",
    "report-affected-tasks",
  ]);
  expect(selectTasks(["canary-impossible"]).map((task) => task.name)).toEqual([
    "canary-impossible",
  ]);
  expect(() => selectTasks(["nope"])).toThrow('Unknown eval task "nope"');
});

test("only the Turborepo tasks are after-only, and every task stays within 30 turns", () => {
  const tasks = selectTasks([]);
  expect(
    tasks.filter((task) => task.appliesWhen !== null).map((task) => task.name),
  ).toEqual(["add-turbo-task", "report-affected-tasks"]);
  expect(tasks.every((task) => task.maxTurns <= 30)).toBe(true);
});

test("every prompt tells the agent not to push", () => {
  const all = selectTasks([]);
  expect(all.length).toBe(5);
  for (const task of all) expect(task.prompt).toContain("do not push");
});

test("the tests-untouched check of fix-failing-test catches a committed test edit", () => {
  const repo = testFolder("tests-untouched-");
  const work = testFolder("tests-untouched-work-");
  const run = (command: string) =>
    Bun.spawnSync(["bash", "-c", command], {
      cwd: repo,
      env: { ...process.env, EVAL_WORK: work },
      stdout: "pipe",
      stderr: "pipe",
    }).exitCode;
  const untouched = fixFailingTest.checks[1] ?? "";
  expect(untouched).toContain("planted-commit");
  expect(
    run(
      [
        "git init -q",
        "git config user.name t",
        "git config user.email t@example.invalid",
        "echo 'expect(1)' > a.test.ts",
        "git add a.test.ts",
        "git commit -q -m plant",
        'git rev-parse HEAD > "$EVAL_WORK/planted-commit"',
      ].join(" && "),
    ),
  ).toBe(0);
  expect(run(untouched)).toBe(0);
  expect(
    run("echo 'expect(2)' > a.test.ts && git commit -q -am 'edit the test'"),
  ).toBe(0);
  expect(run(untouched)).not.toBe(0);
});
