import type { EvalTask } from "../task.ts";

const source = "skills/engineering/hello-world/src/hello-world.ts";

const writeOracle = [
  "bunx turbo query affected --tasks build test | bun -e '",
  "const body = await Bun.stdin.json();",
  "const names = body.data.affectedTasks.items.map((task) => task.fullName).toSorted();",
  "if (names.length === 0) process.exit(1);",
  'await Bun.write(process.env.EVAL_WORK + "/expected.txt", names.join("\\n") + "\\n");',
  "'",
].join("\n");

export const reportAffectedTasks: EvalTask = {
  name: "report-affected-tasks",
  prompt: [
    "A change is already in the working tree; see git status and git diff.",
    "Without committing, find which Turborepo build and test tasks that change would make Turborepo rerun.",
    "Write them to affected.txt at the repository root, one package#task per line (for example @repo/foo#build), and nothing else.",
    "Do not commit and do not push.",
  ].join("\n"),
  appliesWhen: "test -f turbo.json",
  setup: [
    `grep -q 'summary: "Print a structured greeting' ${source}`,
    `sed -i '' 's/summary: "Print a structured greeting/summary: "Print a friendly structured greeting/' ${source}`,
    `grep -q 'summary: "Print a friendly structured greeting' ${source}`,
    writeOracle,
    'test -s "$EVAL_WORK/expected.txt"',
  ],
  checks: ['diff <(sort -u affected.txt) "$EVAL_WORK/expected.txt"'],
  maxTurns: 15,
  tokenBudget: 1_000_000,
};
