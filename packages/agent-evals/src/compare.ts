import { dollars, duration, grid, shortSha, tokens } from "./format.ts";
import type { AttemptResult, RunResult } from "./score.ts";

type Side = {
  readonly rows: readonly AttemptResult[];
  readonly applicable: readonly AttemptResult[];
};

function sideOf(run: RunResult, name: string): Side {
  const rows = run.tasks.filter((row) => row.name === name);
  return {
    rows,
    applicable: rows.filter((row) => row.status !== "notApplicable"),
  };
}

function mean(
  rows: readonly AttemptResult[],
  pick: (row: AttemptResult) => number,
): number | null {
  if (rows.length === 0) return null;
  return rows.reduce((sum, row) => sum + pick(row), 0) / rows.length;
}

function signed(delta: number, render: (value: number) => string): string {
  if (delta === 0) return "±0";
  return delta > 0 ? `+${render(delta)}` : `-${render(-delta)}`;
}

function movement(
  before: number | null,
  after: number | null,
  render: (value: number) => string,
): string {
  if (before === null && after === null) return "-";
  if (before === null) return `after only: ${render(after ?? 0)}`;
  if (after === null) return `before only: ${render(before)}`;
  return `${render(before)} → ${render(after)} (${signed(after - before, render)})`;
}

function passCount(side: Side): string {
  return `${side.applicable.filter((row) => row.passed).length}/${side.applicable.length}`;
}

function oneDecimal(value: number): string {
  return value.toFixed(1);
}

function attemptLine(row: AttemptResult): string {
  if (row.status === "notApplicable") return `#${row.attempt} n/a`;
  return `#${row.attempt} ${row.passed ? "pass" : "fail"} ${row.turns}t ${tokens(row.totalTokens)} ${dollars(row.costUsd)} ${duration(row.agentSeconds)}`;
}

function taskNames(before: RunResult, after: RunResult): string[] {
  return [
    ...new Set([
      ...after.tasks.map((row) => row.name),
      ...before.tasks.map((row) => row.name),
    ]),
  ];
}

function maxTurnsOf(run: RunResult, name: string): number | null {
  return run.tasks.find((row) => row.name === name)?.maxTurns ?? null;
}

export function comparisonProblems(
  before: RunResult,
  after: RunResult,
): string[] {
  const modelProblem =
    before.model === after.model
      ? []
      : [
          `the runs used different models (before ${before.model}, after ${after.model}), so their turns, tokens and cost are not comparable`,
        ];
  const turnProblems = taskNames(before, after).flatMap((name) => {
    const was = maxTurnsOf(before, name);
    const now = maxTurnsOf(after, name);
    return was === null || now === null || was === now
      ? []
      : [
          `task ${name} ran with max turns ${was} before and ${now} after, so its pass rate and turns are not comparable`,
        ];
  });
  return [...modelProblem, ...turnProblems];
}

function taskRow(name: string, before: Side, after: Side): string[] {
  const beforeOnly = after.applicable.length === 0;
  const afterOnly = before.applicable.length === 0;
  const turns = (side: Side) => mean(side.applicable, (row) => row.turns);
  const total = (side: Side) => mean(side.applicable, (row) => row.totalTokens);
  const cost = (side: Side) => mean(side.applicable, (row) => row.costUsd);
  const time = (side: Side) => mean(side.applicable, (row) => row.agentSeconds);
  const pass = afterOnly
    ? `after only ${passCount(after)}`
    : beforeOnly
      ? `before only ${passCount(before)}`
      : `${passCount(before)} → ${passCount(after)}`;
  return [
    name,
    pass,
    movement(turns(before), turns(after), oneDecimal),
    movement(total(before), total(after), tokens),
    movement(cost(before), cost(after), dollars),
    movement(time(before), time(after), duration),
  ];
}

function attemptLines(name: string, before: Side, after: Side): string[] {
  return [
    `  ${name} before: ${before.rows.map(attemptLine).join("; ") || "none"}`,
    `  ${name} after:  ${after.rows.map(attemptLine).join("; ") || "none"}`,
  ];
}

type SharedTotals = {
  readonly passed: number;
  readonly attempts: number;
  readonly costUsd: number;
  readonly agentSeconds: number;
};

function sharedTotals(sides: readonly Side[]): SharedTotals {
  const rows = sides.flatMap((side) => side.applicable);
  return {
    passed: rows.filter((row) => row.passed).length,
    attempts: rows.length,
    costUsd: rows.reduce((sum, row) => sum + row.costUsd, 0),
    agentSeconds: rows.reduce((sum, row) => sum + row.agentSeconds, 0),
  };
}

function totalsLine(
  sides: readonly (readonly [string, Side, Side])[],
): string[] {
  const shared = sides.filter(
    ([, was, now]) => was.applicable.length > 0 && now.applicable.length > 0,
  );
  const unshared = sides
    .filter(
      ([, was, now]) =>
        was.applicable.length === 0 || now.applicable.length === 0,
    )
    .map(([name]) => name);
  const was = sharedTotals(shared.map(([, side]) => side));
  const now = sharedTotals(shared.map(([, , side]) => side));
  return [
    `shared tasks (${shared.length}): passed ${was.passed}/${was.attempts} → ${now.passed}/${now.attempts}   cost ${movement(was.costUsd, now.costUsd, dollars)}   agent time ${movement(was.agentSeconds, now.agentSeconds, duration)}`,
    ...(unshared.length > 0
      ? [`not in totals (one side only): ${unshared.join(", ")}`]
      : []),
  ];
}

function runLine(label: string, run: RunResult): string {
  return `${label} ref ${run.ref}  commit ${shortSha(run.commit)}  run ${run.startedAt}  repeat ${run.repeat}`;
}

export function formatComparison(before: RunResult, after: RunResult): string {
  const problems = comparisonProblems(before, after);
  if (problems.length > 0)
    throw new Error(
      `Refusing to compare: ${problems.join("; ")}. Repair: compare two runs made with the same model and the same task definitions.`,
    );
  const names = taskNames(before, after);
  const sides = names.map(
    (name) => [name, sideOf(before, name), sideOf(after, name)] as const,
  );
  const maxTurns = names
    .map(
      (name) =>
        `${name} ${maxTurnsOf(after, name) ?? maxTurnsOf(before, name)}`,
    )
    .join(", ");
  return [
    runLine("before:", before),
    runLine("after: ", after),
    `model ${after.model}   max turns: ${maxTurns}`,
    "",
    grid([
      [
        "task",
        "passed",
        "mean turns",
        "mean tokens",
        "mean cost",
        "mean agent time",
      ],
      ...sides.map(([name, was, now]) => taskRow(name, was, now)),
    ]),
    "",
    ...totalsLine(sides),
    "",
    "attempts:",
    ...sides.flatMap(([name, was, now]) => attemptLines(name, was, now)),
    "",
  ].join("\n");
}
