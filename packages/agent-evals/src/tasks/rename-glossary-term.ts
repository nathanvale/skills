import { type EvalTask, leaveUncommitted } from "../task.ts";

const entry = "'^\\*\\*Coordinator register\\*\\*:'";

export const renameGlossaryTerm: EvalTask = {
  name: "rename-glossary-term",
  prompt: [
    'Rename the glossary term "Coordinator roster" to "Coordinator register" everywhere it is used in this repository, in any letter case.',
    "Leave files under .changeset/ alone: they record history.",
    "List the old name on that glossary entry's _Avoid_ line.",
    leaveUncommitted,
  ].join("\n"),
  appliesWhen: null,
  setup: [],
  checks: [
    "! git grep -i -n 'coordinator roster' -- . ':!.changeset' | grep -v '_Avoid_'",
    `grep -q ${entry} GLOSSARY.md`,
    "grep -qi 'coordinator register' README.md",
    `grep -A4 ${entry} GLOSSARY.md | grep '^_Avoid_' | grep -qi 'coordinator roster'`,
    "bun run format:check",
  ],
  maxTurns: 20,
  tokenBudget: 1_500_000,
};
