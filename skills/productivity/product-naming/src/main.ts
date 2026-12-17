import { runProcess } from "agent-cli-kernel";
import { createProductNamingCli } from "./cli.ts";
import { makeMilliseconds } from "./screen/brands.ts";
import { createLiveScreenPorts } from "./screen/ports.ts";

const DEFAULT_REPO_SEARCH_DELAY_MS = makeMilliseconds(2_100);

if (import.meta.main) {
  const runtime = createProductNamingCli({
    env: process.env,
    ports: createLiveScreenPorts(),
    repoSearchDelayMs: DEFAULT_REPO_SEARCH_DELAY_MS,
  });

  await runProcess(runtime.contract, runtime.setup)(process.argv.slice(2));
}
