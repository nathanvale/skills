import { join } from "node:path";

const cli = join(import.meta.dir, "..", "..", "src", "cli.ts");

export type CliRun = {
  readonly exitCode: number;
  readonly body: unknown;
  readonly message: string;
};

export function runCli(args: readonly string[]): CliRun {
  const ran = Bun.spawnSync([process.execPath, "run", cli, ...args, "--json"], {
    stdout: "pipe",
    stderr: "pipe",
    timeout: 120_000,
  });
  const stdout = ran.stdout.toString();
  if (stdout === "")
    throw new Error(
      `skills ${args.join(" ")} printed no envelope (exit ${String(ran.exitCode)}): ${ran.stderr.toString()}`,
    );
  const body: unknown = JSON.parse(stdout);
  const message: unknown = Reflect.get(Object(body), "message");
  return {
    exitCode: ran.exitCode,
    body,
    message: typeof message === "string" ? message : "",
  };
}
