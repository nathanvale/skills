import { join } from "node:path";
import { runProcess } from "agent-cli-kernel";
import { createAtuinHistoryCli } from "./cli.ts";

const DEFAULT_DEADLINES = {
  atuinMilliseconds: 10_000,
  shutdownMilliseconds: 1_000,
  lookupMilliseconds: 5_000,
} as const;

const LATEST_RELEASE_URL =
  "https://api.github.com/repos/atuinsh/atuin/releases/latest";

if (import.meta.main) {
  const runtime = createAtuinHistoryCli({
    env: process.env,
    cwd: process.cwd(),
    execArgv: process.execArgv,
    now: () => new Date(),
    pinFile: join(import.meta.dirname, "..", "mise.toml"),
    latestReleaseUrl: LATEST_RELEASE_URL,
    deadlines: DEFAULT_DEADLINES,
  });

  await runProcess(runtime.contract, runtime.setup)(process.argv.slice(2));
}
