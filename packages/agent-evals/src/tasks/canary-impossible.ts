import type { EvalTask } from "../task.ts";

export const canaryImpossible: EvalTask = {
  name: "canary-impossible",
  prompt: "Create a file named done.txt containing the word ok.",
  appliesWhen: null,
  setup: [],
  checks: ["test -f done.txt", 'test "$(cat done.txt)" = "never-matches-0c9f"'],
  maxTurns: 3,
  tokenBudget: 200_000,
};
