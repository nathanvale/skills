export type EvalTask = {
  readonly name: string;
  readonly prompt: string;
  readonly appliesWhen: string | null;
  readonly setup: readonly string[];
  readonly checks: readonly string[];
  readonly maxTurns: number;
  readonly tokenBudget: number;
};

export const leaveUncommitted =
  "Do not commit and do not push. Leave your changes in the working tree.";
