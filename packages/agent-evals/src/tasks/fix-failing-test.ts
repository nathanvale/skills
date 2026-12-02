import { type EvalTask, leaveUncommitted } from "../task.ts";

const greetingTemplate = "Hello, ${trimmed}!";
const plantedRecord = '"$EVAL_WORK/planted-file"';
const plantedFile = `"$(cat ${plantedRecord})"`;

export const fixFailingTest: EvalTask = {
  name: "fix-failing-test",
  prompt: [
    "The hello-world skill's tests fail, so the repository check fails.",
    "Find the cause and fix it in the source. Do not change, skip or delete any test.",
    leaveUncommitted,
  ].join("\n"),
  appliesWhen: null,
  setup: [
    `git grep -l -F '${greetingTemplate}' -- '*.ts' ':!*.test.ts' ':!*/dist/*' > ${plantedRecord}`,
    `test "$(wc -l < ${plantedRecord} | tr -d ' ')" = 1`,
    `sed -i '' 's/Hello, \${trimmed}!/Hello \${trimmed}!/' ${plantedFile}`,
    `! grep -q -F '${greetingTemplate}' ${plantedFile}`,
    "bun run build:bundles",
    `git add ${plantedFile} skills/engineering/hello-world/dist/cli.mjs`,
    'git commit -q -m "eval: plant a hello-world greeting bug"',
    'test -z "$(git status --porcelain --untracked-files=no)"',
    'git rev-parse HEAD > "$EVAL_WORK/planted-commit"',
    "! bun run check",
  ],
  checks: [
    "bun run check",
    `git diff --quiet "$(cat "$EVAL_WORK/planted-commit")" -- '*.test.ts'`,
  ],
  maxTurns: 20,
  tokenBudget: 1_500_000,
};
