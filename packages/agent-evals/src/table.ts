import { dollars, duration, grid, shortSha, tokens } from "./format.ts";
import type { AttemptResult, RunResult } from "./score.ts";

const header = [
  "task",
  "try",
  "result",
  "turns",
  "tokens",
  "cost",
  "agent",
  "wall",
  "budget",
];

function resultCell(row: AttemptResult): string {
  if (row.status === "notApplicable") return "n/a (after only)";
  return row.passed ? "pass" : "FAIL";
}

function attemptRow(row: AttemptResult): string[] {
  if (row.status === "notApplicable")
    return [
      row.name,
      String(row.attempt),
      resultCell(row),
      "-",
      "-",
      "-",
      "-",
      "-",
      "-",
    ];
  return [
    row.name,
    String(row.attempt),
    resultCell(row),
    `${row.turns}/${row.maxTurns}`,
    tokens(row.totalTokens),
    dollars(row.costUsd),
    duration(row.agentSeconds),
    duration(row.wallSeconds),
    row.withinBudget ? "ok" : `over ${tokens(row.tokenBudget)}`,
  ];
}

export function formatTable(run: RunResult): string {
  const applicable = run.totals.passed + run.totals.failed;
  const causes = run.tasks
    .filter((row) => row.failureCause !== null)
    .map((row) => `  ${row.name} #${row.attempt}: ${row.failureCause}`);
  return [
    `agent-evals  ref ${run.ref}  commit ${shortSha(run.commit)}  model ${run.model}  host ${run.host}`,
    "",
    grid([header, ...run.tasks.map(attemptRow)]),
    "",
    `passed ${run.totals.passed} of ${applicable}` +
      (run.totals.notApplicable > 0
        ? ` (${run.totals.notApplicable} n/a)`
        : "") +
      `   tokens ${tokens(run.totals.totalTokens)}   cost ${dollars(run.totals.costUsd)}   wall ${duration(run.totals.wallSeconds)}`,
    ...(causes.length > 0 ? ["", "failures:", ...causes] : []),
    "",
  ].join("\n");
}
