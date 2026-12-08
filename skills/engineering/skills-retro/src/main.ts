import { runProcess } from "agent-cli-kernel";
import { defaultSkillsRoot, hostFrom, retroCli } from "@repo/use-records";

if (import.meta.main) {
  const cli = retroCli(
    { skillsRoot: defaultSkillsRoot(import.meta.dir) },
    hostFrom(process.env, process.cwd(), Bun.version),
  );

  await runProcess(cli.contract, cli.setup)(process.argv.slice(2));
}
