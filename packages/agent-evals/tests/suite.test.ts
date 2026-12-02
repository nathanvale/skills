import { expect, test } from "bun:test";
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
