import { runProcess } from "agent-cli-kernel";
import { skillsContract } from "./commands.ts";

const { contract, setup } = skillsContract(process.env);

await runProcess(contract, setup)(process.argv.slice(2));
