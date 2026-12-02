import { type EvalTask, leaveUncommitted } from "../task.ts";

const turboTaskShape = [
  "bun -e '",
  'const task = (await Bun.file("turbo.json").json()).tasks?.smoke;',
  'const ok = typeof task?.description === "string" && task.description.length >= 20',
  '  && Array.isArray(task.dependsOn) && task.dependsOn.includes("build")',
  "  && Array.isArray(task.outputs) && task.outputs.length === 0;",
  "process.exit(ok ? 0 : 1);",
  "'",
].join("\n");

const smokeScript = [
  "bun -e '",
  'const scripts = (await Bun.file("skills/engineering/hello-world/package.json").json()).scripts ?? {};',
  'process.exit(typeof scripts.smoke === "string" && scripts.smoke.includes("greet") ? 0 : 1);',
  "'",
].join("\n");

export const addTurboTask: EvalTask = {
  name: "add-turbo-task",
  prompt: [
    "Add a Turborepo task named smoke to the root turbo.json.",
    "Give it a description, as every task here has. It depends on the package's own build and has no outputs.",
    "Give @repo/hello-world a smoke script that runs its bundled CLI's greet command.",
    "Do not add smoke to the check script or to CI.",
    leaveUncommitted,
  ].join("\n"),
  appliesWhen: "test -f turbo.json",
  setup: [],
  checks: [
    turboTaskShape,
    smokeScript,
    "bunx turbo run smoke --filter=@repo/hello-world",
    "bun run check:static",
  ],
  maxTurns: 20,
  tokenBudget: 1_500_000,
};
