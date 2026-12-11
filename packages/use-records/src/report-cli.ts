import { join } from "node:path";
import type { ParsedPath } from "agent-cli-kernel";
import { contractFor, runProcess } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { stateAddon } from "agent-cli-kernel/addons/state";
import { causes } from "./cli-words.ts";
import type { Host } from "./host.ts";
import { reportAddCommand } from "./report-add.ts";
import type { SkillDefinition } from "./report-prepare.ts";
import { definedSkill } from "./report-prepare.ts";
import { switchOffCommand, switchOnCommand } from "./report-switch.ts";
import type { SwitchState } from "./report-switch-pending.ts";
import {
  switchPendingCommand,
  switchPendingIdentity,
  switchStatusCommand,
} from "./report-switch-pending.ts";

type ReportRuntime = {
  readonly contract: ReturnType<typeof contractFor>;
  readonly setup: {
    readonly addons: {
      readonly programs: ReturnType<typeof programsAddon>;
    };
    readonly emergencyRecord: SwitchState["emergencyRecord"];
  };
};

export function reportCli(
  definition: SkillDefinition,
  host: Host,
): ReportRuntime {
  const { skill } = definedSkill(definition);
  const state = stateAddon({
    root: host.stateRoot.ok
      ? join(host.stateRoot.root, "switch-state")
      : "/invalid-state-root",
    report: switchPendingIdentity(skill.value),
  });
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
      reportAddCommand(definition, host, parsePath, state),
      switchOnCommand(skill.value, state, host),
      switchOffCommand(skill.value, state, host),
      switchStatusCommand(skill.value, host),
      switchPendingCommand(skill.value, state, host),
    ],
    state: state.descriptor,
    installedAddons: ["programs", "state"],
  });
  pathBoundary.parse = contract.boundary.path;
  return {
    contract,
    setup: {
      addons: { programs: programsAddon() },
      emergencyRecord: state.emergencyRecord,
    },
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
