import { runProcess } from "agent-cli-kernel";
import { hostFrom, retroCli } from "@repo/use-records";

await runProcess(
  retroCli(
    { skills: ["node-design", "test-design", "typescript-design"] },
    hostFrom(process.env, process.cwd(), Bun.version),
  ),
)(process.argv.slice(2));
