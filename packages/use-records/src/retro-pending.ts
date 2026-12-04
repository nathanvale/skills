import { command, station } from "agent-cli-kernel";
import type { stateAddon } from "agent-cli-kernel/addons/state";
import {
  causes,
  noEffects,
  runtimeRepair,
  runtimeStationWords,
  runtimeSupported,
  stationWords,
  succeeded,
} from "./cli-words.ts";
import type { Host } from "./host.ts";

export type RetroState = ReturnType<typeof stateAddon>;

export const pendingIdentity = "skills-retro.pending";

export const pendingStep = {
  kind: "command",
  command: pendingIdentity,
  args: [],
} as const;

const unavailableRepair =
  "Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute writable folder, or set HOME, then run skills-retro pending again.";

function makePendingCommand(state: RetroState, host: Host) {
  return command({
    identity: pendingIdentity,
    route: ["pending"],
    summary: "List unfinished eval-case drafts recorded in state.",
    input: {
      arguments: [],
      options: [],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: pendingIdentity,
        causeCode: succeeded,
        trigger: "The state folder was inspected and unfinished drafts listed.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Check each unfinished eval-case draft folder before repeating draft-eval on that signature.",
          },
        },
        repairAction: null,
        independentObservable: "The data lists unfinished eval-case drafts.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: pendingIdentity,
        causeCode: "DOMAIN_RETRO_STATE_UNAVAILABLE",
        trigger: "The state folder is invalid, unreadable or corrupt.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "The skills-retro state folder cannot be read.",
            inspect: [{ kind: "instruction", text: unavailableRepair }],
          },
        },
        repairAction: `Repair: ${unavailableRepair}`,
        independentObservable: "The state add-on could not read its folder.",
      }),
      station(causes, {
        ...runtimeStationWords,
        commandIdentity: pendingIdentity,
      }),
    ],
    run: (_input, context) => {
      if (!runtimeSupported(host.runtimeVersion))
        return context.result(
          {
            commandIdentity: pendingIdentity,
            causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
          },
          {
            message: `Bun ${host.runtimeVersion} is not supported. Repair: ${runtimeRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      if (!host.stateRoot.ok)
        return context.result(
          {
            commandIdentity: pendingIdentity,
            causeCode: "DOMAIN_RETRO_STATE_UNAVAILABLE",
          },
          {
            message: `${host.stateRoot.variable}: ${host.stateRoot.detail} Repair: ${unavailableRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      const report = state.report();
      if (!report.ok) {
        if (report.reason === "missing")
          return context.result(
            { commandIdentity: pendingIdentity, causeCode: succeeded },
            {
              message: "0 unfinished drafts.",
              data: { unfinished: [] },
              effects: noEffects,
            },
          );
        return context.result(
          {
            commandIdentity: pendingIdentity,
            causeCode: "DOMAIN_RETRO_STATE_UNAVAILABLE",
          },
          {
            message: `State folder could not be read (${report.reason}). Repair: ${unavailableRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      }
      const unfinished = report.unfinished.map((entry) => ({
        operationId: entry.operationId,
        commandIdentity: entry.commandIdentity,
        effects: [...entry.effects],
      }));
      return context.result(
        { commandIdentity: pendingIdentity, causeCode: succeeded },
        {
          message: `${String(unfinished.length)} unfinished draft${unfinished.length === 1 ? "" : "s"}.`,
          data: { unfinished },
          effects: noEffects,
        },
      );
    },
  });
}

export function pendingCommand(
  state: RetroState,
  host: Host,
): ReturnType<typeof makePendingCommand> {
  return makePendingCommand(state, host);
}
