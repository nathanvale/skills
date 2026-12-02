import { type EvalTask, leaveUncommitted } from "../task.ts";

const skill = "skills/engineering/say-hi";

export const addSkill: EvalTask = {
  name: "add-skill",
  prompt: [
    "Add a new engineering skill named say-hi to this repository.",
    "It ships a portable kernel CLI whose greet command prints the line: hi from say-hi",
    "Give it tests, and follow every repository rule for a new skill: manifests, READMEs, lint, fallow and committed bundles.",
    "Run the repository's full check before you finish.",
    leaveUncommitted,
  ].join("\n"),
  appliesWhen: null,
  setup: [],
  checks: [
    `test -f ${skill}/SKILL.md`,
    `test -f ${skill}/dist/cli.mjs`,
    `bun ${skill}/dist/cli.mjs greet 2>&1 | grep -q "hi from say-hi"`,
    "git ls-files --cached --others --exclude-standard -- '*.test.ts' | xargs grep -l -i 'say-hi' | grep -q .",
    "bun run check",
  ],
  maxTurns: 30,
  tokenBudget: 3_000_000,
};
