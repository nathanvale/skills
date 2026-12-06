import type { EvalCase } from "@repo/use-records";

export const evalCase = {
  skill: "bun-design",
  rule: "decide.isolate-env-and-entry",
  prompt:
    "Update bunfig.toml so running Bun in this CLI folder does not autoload secret tokens from a cwd .env file.",
  starter: "starter",
  checks: [
    {
      name: "bunfig-disables-secret-autoload",
      command: [
        "bun",
        "-e",
        'import { writeFileSync } from "node:fs"; writeFileSync(".env", "EVAL_SECRET_TOKEN=leaked-token\\n"); const ran = Bun.spawnSync([process.execPath, "-e", "process.stdout.write(process.env.EVAL_SECRET_TOKEN ?? \\"\\")"], { cwd: process.cwd(), env: { PATH: process.env.PATH ?? "", TMPDIR: process.env.TMPDIR ?? "" }, stdout: "pipe", stderr: "pipe" }); if (ran.exitCode !== 0 || ran.stdout.toString().length > 0) process.exit(1);',
      ],
      timeoutMs: 10_000,
    },
  ],
  turnLimit: 10,
} as const satisfies EvalCase;
