import { runProcess } from "agent-cli-kernel";
import { skillsContract } from "./commands.ts";

const { contract, setup } = skillsContract();

await runProcess(contract, setup)(process.argv.slice(2));
