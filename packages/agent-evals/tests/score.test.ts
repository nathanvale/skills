import { expect, test } from "bun:test";
import { parseClaudeResult } from "../src/claude-result.ts";
import { scoreAttempt } from "../src/score.ts";
import { miniClaudeJson, outcome, twoCheckTask } from "./support/outcomes.ts";

function score(overrides: Parameters<typeof outcome>[0]) {
  return scoreAttempt({
    task: twoCheckTask,
    attempt: 1,
    outcome: outcome(overrides),
    wallSeconds: 90,
  });
}

test("the real Mini result JSON parses into turns, four token counts and cost", () => {
  expect(parseClaudeResult(miniClaudeJson)).toEqual({
    ok: true,
    metrics: {
      turns: 1,
      inputTokens: 2,
      outputTokens: 4,
      cacheCreationTokens: 17618,
      cacheReadTokens: 12552,
      costUsd: 0.07177120000000001,
      durationMs: 827,
      isError: false,
      subtype: "success",
      resultText: "ok",
    },
  });
});

test("garbage, an empty stdout and a result without usage are each refused with a named cause", () => {
  expect(parseClaudeResult("Error: rate limited")).toEqual({
    ok: false,
    cause: "claude stdout is not a result object: Error: rate limited",
  });
  expect(parseClaudeResult("")).toEqual({
    ok: false,
    cause: "claude printed nothing on stdout",
  });
  expect(
    parseClaudeResult(
      '{"type":"result","num_turns":3,"total_cost_usd":0.5,"duration_ms":10}',
    ),
  ).toEqual({
    ok: false,
    cause:
      "claude result lacks numeric usage.input_tokens, usage.output_tokens, usage.cache_creation_input_tokens, usage.cache_read_input_tokens",
  });
});

test("an attempt passes only when setup, the agent result and every check succeed", () => {
  const passed = score({});
  expect({
    status: passed.status,
    passed: passed.passed,
    failureCause: passed.failureCause,
    totalTokens: passed.totalTokens,
    withinBudget: passed.withinBudget,
    cloneRemoved: passed.cloneRemoved,
  }).toEqual({
    status: "passed",
    passed: true,
    failureCause: null,
    totalTokens: 30176,
    withinBudget: true,
    cloneRemoved: true,
  });
});

test("one failing check fails the attempt and names that check", () => {
  const failed = score({
    checks: [
      { index: 0, exitCode: 0, outputTail: "" },
      { index: 1, exitCode: 1, outputTail: "no b.txt" },
    ],
  });
  expect({ passed: failed.passed, cause: failed.failureCause }).toEqual({
    passed: false,
    cause: "check 2 of 2 failed with exit 1: test -f b.txt",
  });
});

test("a check the remote never reported counts as failed, not passed", () => {
  const failed = score({ checks: [{ index: 0, exitCode: 0, outputTail: "" }] });
  expect({ passed: failed.passed, cause: failed.failureCause }).toEqual({
    passed: false,
    cause: "check 2 of 2 failed with exit -1: test -f b.txt",
  });
});

test("a failed setup, unparseable agent output and a harness fault each fail the attempt", () => {
  expect(score({ setupExitCode: 1, setupTail: "plant missing" })).toMatchObject(
    {
      passed: false,
      status: "failed",
      failureCause: "setup failed with exit 1: plant missing",
    },
  );
  expect(score({ claudeStdout: "not json", claudeExitCode: 1 })).toMatchObject({
    passed: false,
    failureCause:
      "agent output unparseable (claude exit 1): claude stdout is not a result object: not json",
  });
  expect(score({ fatal: "bun install failed" })).toMatchObject({
    passed: false,
    failureCause: "harness: bun install failed",
  });
});

test("a task whose precondition fails is not applicable, neither pass nor fail", () => {
  expect(score({ applies: false, setupExitCode: null })).toMatchObject({
    status: "notApplicable",
    passed: false,
    failureCause: null,
  });
});

test("going over the token budget is reported but does not fail a passing attempt", () => {
  const over = scoreAttempt({
    task: { ...twoCheckTask, tokenBudget: 1000 },
    attempt: 2,
    outcome: outcome({}),
    wallSeconds: 5,
  });
  expect({ passed: over.passed, withinBudget: over.withinBudget }).toEqual({
    passed: true,
    withinBudget: false,
  });
});

test("an agent result marked as an error fails the attempt even when every check passes", () => {
  const errored = miniClaudeJson
    .replace('"is_error": false', '"is_error": true')
    .replace('"subtype": "success"', '"subtype": "error_max_turns"');
  expect(errored).toContain('"is_error": true');
  expect(score({ claudeStdout: errored })).toMatchObject({
    passed: false,
    status: "failed",
    failureCause: "agent ended with an error result (error_max_turns)",
  });
});

test("an attempt whose clone removal was never confirmed fails, applicable or not", () => {
  const kept =
    "harness: the remote script never confirmed it removed the clone; check the Mini's temp folder";
  expect(score({ removed: null })).toMatchObject({
    passed: false,
    status: "failed",
    failureCause: kept,
  });
  expect(
    score({ removed: null, applies: false, setupExitCode: null }),
  ).toMatchObject({ passed: false, status: "failed", failureCause: kept });
});
