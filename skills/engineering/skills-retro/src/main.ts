import { runProcess } from "agent-cli-kernel";
import { hostFrom, retroCli } from "@repo/use-records";

const cli = retroCli(
  { skills: ["node-design", "test-design", "typescript-design"] },
  hostFrom(process.env, process.cwd(), Bun.version),
);

await runProcess(cli.contract, cli.setup)(process.argv.slice(2));
