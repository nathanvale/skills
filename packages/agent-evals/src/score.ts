import { type ClaudeMetrics, parseClaudeResult } from "./claude-result.ts";
import type { RemoteOutcome } from "./remote-script.ts";
import type { EvalTask } from "./task.ts";

export type CheckResult = {
  readonly command: string;
  readonly exitCode: number;
  readonly outputTail: string;
};

export type AttemptStatus = "passed" | "failed" | "notApplicable";

export type AttemptResult = {
  readonly name: string;
  readonly attempt: number;
  readonly status: AttemptStatus;
  readonly passed: boolean;
  readonly failureCause: string | null;
  readonly setupExitCode: number | null;
  readonly checks: readonly CheckResult[];
  readonly turns: number;
  readonly maxTurns: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheCreationTokens: number;
  readonly cacheReadTokens: number;
  readonly totalTokens: number;
  readonly tokenBudget: number;
  readonly withinBudget: boolean;
  readonly costUsd: number;
  readonly agentSeconds: number;
  readonly wallSeconds: number;
  readonly agentSubtype: string | null;
  readonly resultTail: string;
  readonly cloneRemoved: boolean;
};

export type RunTotals = {
  readonly passed: number;
  readonly failed: number;
  readonly notApplicable: number;
  readonly costUsd: number;
  readonly totalTokens: number;
  readonly wallSeconds: number;
};

export type RunResult = {
  readonly schemaVersion: 1;
  readonly ref: string;
  readonly commit: string;
  readonly model: string;
  readonly host: string;
  readonly repo: string;
  readonly repeat: number;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly tasks: readonly AttemptResult[];
  readonly totals: RunTotals;
};

type Attempt = {
  readonly task: EvalTask;
  readonly attempt: number;
  readonly outcome: RemoteOutcome;
  readonly wallSeconds: number;
};

const noMetrics = {
  turns: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheCreationTokens: 0,
  cacheReadTokens: 0,
  costUsd: 0,
  agentSubtype: null,
  resultTail: "",
} as const;

function tail(text: string, characters: number): string {
  return text.length <= characters ? text : text.slice(-characters);
}

function checkResults(
  task: EvalTask,
  outcome: RemoteOutcome,
): readonly CheckResult[] {
  return task.checks.map((command, index) => {
    const reported = outcome.checks.find((check) => check.index === index);
    return {
      command,
      exitCode: reported?.exitCode ?? -1,
      outputTail: reported?.outputTail ?? "",
    };
  });
}

function earlyCause(outcome: RemoteOutcome): string | null {
  if (outcome.fatal !== null) return `harness: ${outcome.fatal}`;
  if (outcome.setupExitCode === null)
    return "harness: the remote script ended before setup reported";
  if (outcome.setupExitCode !== 0)
    return `setup failed with exit ${outcome.setupExitCode}: ${tail(outcome.setupTail, 300)}`;
  return null;
}

function checkCause(checks: readonly CheckResult[]): string | null {
  const failed = checks.findIndex((check) => check.exitCode !== 0);
  if (failed === -1) return null;
  const check = checks[failed];
  return `check ${failed + 1} of ${checks.length} failed with exit ${check?.exitCode ?? -1}: ${check?.command.split("\n")[0] ?? ""}`;
}

function base(attempt: Attempt) {
  return {
    name: attempt.task.name,
    attempt: attempt.attempt,
    setupExitCode: attempt.outcome.setupExitCode,
    maxTurns: attempt.task.maxTurns,
    tokenBudget: attempt.task.tokenBudget,
    agentSeconds: attempt.outcome.agentSeconds ?? 0,
    wallSeconds: attempt.wallSeconds,
    cloneRemoved: attempt.outcome.removed !== null,
  };
}

function withoutAgent(
  attempt: Attempt,
  status: AttemptStatus,
  failureCause: string | null,
): AttemptResult {
  return {
    ...base(attempt),
    ...noMetrics,
    status,
    passed: false,
    failureCause,
    checks: [],
    totalTokens: 0,
    withinBudget: true,
  };
}

const cloneKept =
  "harness: the remote script never confirmed it removed the clone; check the Mini's temp folder";

function agentCauseOf(
  parsed: ReturnType<typeof parseClaudeResult>,
  claudeExitCode: number | null,
): string | null {
  if (!parsed.ok)
    return `agent output unparseable (claude exit ${claudeExitCode ?? "none"}): ${parsed.cause}`;
  if (parsed.metrics.isError)
    return `agent ended with an error result (${parsed.metrics.subtype})`;
  return null;
}

export function scoreAttempt(attempt: Attempt): AttemptResult {
  const { outcome, task } = attempt;
  const cleanupCause = outcome.removed === null ? cloneKept : null;
  if (outcome.fatal === null && outcome.applies === false)
    return cleanupCause === null
      ? withoutAgent(attempt, "notApplicable", null)
      : withoutAgent(attempt, "failed", cleanupCause);
  const early = earlyCause(outcome);
  if (early !== null) return withoutAgent(attempt, "failed", early);
  const parsed = parseClaudeResult(outcome.claudeStdout ?? "");
  const checks = checkResults(task, outcome);
  const failureCause =
    agentCauseOf(parsed, outcome.claudeExitCode) ??
    checkCause(checks) ??
    cleanupCause;
  return {
    ...base(attempt),
    ...(parsed.ok ? agentFields(parsed.metrics, task) : unparsedFields),
    status: failureCause === null ? "passed" : "failed",
    passed: failureCause === null,
    failureCause,
    checks,
  };
}

const unparsedFields = { ...noMetrics, totalTokens: 0, withinBudget: true };

function agentFields(metrics: ClaudeMetrics, task: EvalTask) {
  const totalTokens =
    metrics.inputTokens +
    metrics.outputTokens +
    metrics.cacheCreationTokens +
    metrics.cacheReadTokens;
  return {
    turns: metrics.turns,
    inputTokens: metrics.inputTokens,
    outputTokens: metrics.outputTokens,
    cacheCreationTokens: metrics.cacheCreationTokens,
    cacheReadTokens: metrics.cacheReadTokens,
    totalTokens,
    withinBudget: totalTokens <= task.tokenBudget,
    costUsd: metrics.costUsd,
    agentSubtype: metrics.subtype,
    resultTail: tail(metrics.resultText, 600),
  };
}

export function totalsOf(attempts: readonly AttemptResult[]): RunTotals {
  return {
    passed: attempts.filter((row) => row.status === "passed").length,
    failed: attempts.filter((row) => row.status === "failed").length,
    notApplicable: attempts.filter((row) => row.status === "notApplicable")
      .length,
    costUsd: attempts.reduce((sum, row) => sum + row.costUsd, 0),
    totalTokens: attempts.reduce((sum, row) => sum + row.totalTokens, 0),
    wallSeconds: attempts.reduce((sum, row) => sum + row.wallSeconds, 0),
  };
}
