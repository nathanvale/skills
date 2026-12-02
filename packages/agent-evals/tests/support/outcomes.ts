import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RemoteOutcome } from "../../src/remote-script.ts";
import type { AttemptResult, RunResult } from "../../src/score.ts";
import type { EvalTask } from "../../src/task.ts";

export const miniClaudeJson = readFileSync(
  join(import.meta.dir, "..", "fixtures", "claude-result-mini.json"),
  "utf8",
);

export const twoCheckTask: EvalTask = {
  name: "two-checks",
  prompt: "Do the thing.",
  appliesWhen: null,
  setup: ["true"],
  checks: ["test -f a.txt", "test -f b.txt"],
  maxTurns: 5,
  tokenBudget: 40_000,
};

export function outcome(overrides: Partial<RemoteOutcome>): RemoteOutcome {
  return {
    fatal: null,
    applies: true,
    setupExitCode: 0,
    setupTail: "",
    claudeExitCode: 0,
    claudeStdout: miniClaudeJson,
    agentSeconds: 12,
    checks: [
      { index: 0, exitCode: 0, outputTail: "" },
      { index: 1, exitCode: 0, outputTail: "" },
    ],
    removed: "remote-temp/tmp.example",
    ...overrides,
  };
}

export function attemptRow(overrides: Partial<AttemptResult>): AttemptResult {
  return {
    name: "two-checks",
    attempt: 1,
    status: "passed",
    passed: true,
    failureCause: null,
    setupExitCode: 0,
    checks: [],
    turns: 10,
    maxTurns: 20,
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationTokens: 0,
    cacheReadTokens: 0,
    totalTokens: 100_000,
    tokenBudget: 1_000_000,
    withinBudget: true,
    costUsd: 1,
    agentSeconds: 50,
    wallSeconds: 60,
    agentSubtype: "success",
    resultTail: "",
    cloneRemoved: true,
    ...overrides,
  };
}

export function runOf(
  overrides: Partial<RunResult>,
  tasks: readonly AttemptResult[],
): RunResult {
  return {
    schemaVersion: 1,
    ref: "main",
    commit: "ad9d3df70df4f7cfd31a4c2660c0a85db9e5f5ca",
    model: "claude-sonnet-5-5",
    host: "mac-mini",
    repo: "https://github.com/nathanvale/skills",
    repeat: 2,
    startedAt: "2026-12-02T06:00:00.000Z",
    finishedAt: "2026-12-02T06:30:00.000Z",
    tasks,
    totals: {
      passed: tasks.filter((row) => row.status === "passed").length,
      failed: tasks.filter((row) => row.status === "failed").length,
      notApplicable: tasks.filter((row) => row.status === "notApplicable")
        .length,
      costUsd: tasks.reduce((sum, row) => sum + row.costUsd, 0),
      totalTokens: tasks.reduce((sum, row) => sum + row.totalTokens, 0),
      wallSeconds: tasks.reduce((sum, row) => sum + row.wallSeconds, 0),
    },
    ...overrides,
  };
}
