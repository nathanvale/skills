import { runProcess } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { skillsContract } from "./commands.ts";

await runProcess(skillsContract, { addons: { programs: programsAddon() } })(
  process.argv.slice(2),
);
