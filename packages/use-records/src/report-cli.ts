import type { ParsedPath } from "agent-cli-kernel";
import { contractFor, runProcess } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { causes } from "./cli-words.ts";
import type { Host } from "./host.ts";
import { reportAddCommand } from "./report-add.ts";
import type { SkillDefinition } from "./report-prepare.ts";
import { definedSkill } from "./report-prepare.ts";
import {
  switchOffCommand,
  switchOnCommand,
  switchStatusCommand,
} from "./report-switch.ts";

type ReportRuntime = {
  readonly contract: ReturnType<typeof contractFor>;
  readonly setup: {
    readonly addons: {
      readonly programs: ReturnType<typeof programsAddon>;
    };
  };
};

export function reportCli(
  definition: SkillDefinition,
  host: Host,
): ReportRuntime {
  const { skill } = definedSkill(definition);
  const pathBoundary: { parse?: (value: string) => ParsedPath } = {};
  const parsePath = (value: string): ParsedPath => {
    if (pathBoundary.parse === undefined)
      throw new Error(
        "Path boundary read before reportCli contract was built.",
      );
    return pathBoundary.parse(value);
  };
  const contract = contractFor({
    cli: definition.skill,
    causes,
    commands: [
      reportAddCommand(definition, host, parsePath),
      switchOnCommand(skill.value, host),
      switchOffCommand(skill.value, host),
      switchStatusCommand(skill.value, host),
    ],
    installedAddons: ["programs"],
  });
  pathBoundary.parse = contract.boundary.path;
  return {
    contract,
    setup: { addons: { programs: programsAddon() } },
  };
}

export async function runReportProcess(
  definition: SkillDefinition,
  host: Host,
  argv: readonly string[],
): Promise<void> {
  const cli = reportCli(definition, host);
  await runProcess(cli.contract, cli.setup)(argv);
}
