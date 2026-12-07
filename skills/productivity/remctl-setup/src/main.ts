import { runProcess } from "agent-cli-kernel";
import {
  createRemctlSetupCli,
  DEFAULT_DEADLINES,
  DEFAULT_LATEST_RELEASE_URL,
} from "./cli.ts";

if (import.meta.main) {
  const runtime = createRemctlSetupCli({
    env: process.env,
    execArgv: process.execArgv,
    latestReleaseUrl: DEFAULT_LATEST_RELEASE_URL,
    deadlines: DEFAULT_DEADLINES,
  });
  await runProcess(runtime.contract, runtime.setup)(process.argv.slice(2));
}
