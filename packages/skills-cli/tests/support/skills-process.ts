import { join } from "node:path";

const skillsCliEntry = join(import.meta.dir, "..", "..", "src", "cli.ts");

export type ProcessRun = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

export function runProcess(
  argv: readonly string[],
  env: Readonly<Record<string, string>>,
  stdin: string | null = null,
): ProcessRun {
  const ran = Bun.spawnSync([...argv], {
    env: { ...env },
    stdin: stdin === null ? "ignore" : new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
    timeout: 240_000,
    killSignal: "SIGKILL",
  });
  return {
    exitCode: ran.exitCode,
    stdout: ran.stdout.toString(),
    stderr: ran.stderr.toString(),
  };
}

export function runSkills(
  args: readonly string[],
  env: Readonly<Record<string, string>>,
): ProcessRun {
  return runProcess([process.execPath, skillsCliEntry, ...args], env);
}

export function envelopeOf(run: ProcessRun): unknown {
  return JSON.parse(run.stdout);
}
