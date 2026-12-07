import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import { OUTPUT_LIMIT_BYTES } from "../causes.ts";
import { buildEnvWrapperArgs } from "../doctor/rules.ts";
import type { AgentReportOutcome } from "./rules.ts";
import { classifyAgentReportRun } from "./rules.ts";

type ReadAgentReportOptions = {
  readonly programs: Pick<ProgramsCapability, "inspect">;
  readonly envProgram: ParsedPath;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly executablePath: string;
  readonly timeoutMilliseconds: number;
  readonly shutdownMilliseconds: number;
};

export async function readAgentReport(
  options: ReadAgentReportOptions,
): Promise<AgentReportOutcome> {
  const result = await options.programs.inspect({
    executable: options.envProgram,
    args: buildEnvWrapperArgs(options.env, options.executablePath, [
      "doctor",
      "--for-agent",
      "--json",
    ]),
    timeoutMilliseconds: options.timeoutMilliseconds,
    outputLimitBytes: OUTPUT_LIMIT_BYTES,
    shutdownMilliseconds: options.shutdownMilliseconds,
  });
  return classifyAgentReportRun(result, programDetails(result));
}
