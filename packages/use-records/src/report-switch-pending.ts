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
import type { SwitchStatus } from "./recording-switch.ts";
import {
  evaluateSwitch,
  statusData,
  statusMessage,
  switchRepairs,
} from "./recording-switch.ts";

export type SwitchState = ReturnType<typeof stateAddon>;

export function switchPendingIdentity(skill: string): string {
  return `${skill}.report.switch.pending`;
}

export const coordinationRepairs = {
  unconfirmed:
    "Run report switch pending to see the operation id, then check switch.json in the state root by hand. That switch stays blocked until a qualified close exists.",
  held: "Run report switch pending to see the other switch change, wait for it to end, then run report switch again.",
  unresolved:
    "Run report switch pending to inspect the unfinished switch change and check switch.json by hand before retrying.",
  unavailable:
    "Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute writable folder, or set HOME, then run report switch again.",
} as const;

export const emptySwitchInput = {
  arguments: [],
  options: [],
  constraints: [],
  deadlineSupported: false,
  additionalArguments: false,
  additionalOptions: false,
} as const;

const stateStationWords = {
  ...stationWords,
  causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID",
  trigger:
    "NATHANVALE_SKILLS_STATE_HOME is relative, or no absolute state folder can be found.",
  guidance: { next: { kind: "instruction", text: switchRepairs.state } },
  repairAction: `Repair: ${switchRepairs.state}`,
} as const;

const writeStationWords = {
  ...stationWords,
  causeCode: "DOMAIN_REPORT_WRITE_FAILED",
  trigger:
    "The switch.json write started, but the state root folder or switch.json could not be written.",
  guidance: {
    handoff: {
      owner: "human",
      reason: "The switch.json write started and failed.",
      inspect: [{ kind: "instruction", text: switchRepairs.write }],
    },
  },
  repairAction: `Repair: ${switchRepairs.write}`,
  independentObservable: "switch.json was not updated.",
} as const;

function switchHandoff(skill: string, reason: string) {
  return {
    handoff: {
      owner: "human",
      reason,
      inspect: [
        { kind: "command", command: switchPendingIdentity(skill), args: [] },
      ],
    },
  } as const;
}

function makeSwitchChangingStations<const Identity extends string>(
  skill: string,
  identity: Identity,
) {
  return [
    station(causes, {
      ...stateStationWords,
      commandIdentity: identity,
      independentObservable: "switch.json was not written.",
    }),
    station(causes, { ...writeStationWords, commandIdentity: identity }),
    station(causes, {
      ...stationWords,
      commandIdentity: identity,
      causeCode: "DOMAIN_SWITCH_UNCONFIRMED",
      trigger:
        "switch.json was written but could not be confirmed on read-back.",
      guidance: switchHandoff(
        skill,
        "The switch.json write could not be confirmed on read-back.",
      ),
      repairAction: `Repair: ${coordinationRepairs.unconfirmed}`,
      independentObservable:
        "Read-back did not confirm switch.json matched the requested state.",
    }),
    station(causes, {
      ...stationWords,
      commandIdentity: identity,
      causeCode: "DOMAIN_SWITCH_HELD",
      trigger: "Another switch change holds the lock for this state root.",
      guidance: switchHandoff(
        skill,
        "Another recording switch change is in progress.",
      ),
      repairAction: `Repair: ${coordinationRepairs.held}`,
      independentObservable: "The state add-on refused with held-lock.",
    }),
    station(causes, {
      ...stationWords,
      commandIdentity: identity,
      causeCode: "DOMAIN_SWITCH_UNRESOLVED",
      trigger:
        "An earlier recording switch change for this state root never finished.",
      guidance: switchHandoff(
        skill,
        "An earlier recording switch change never finished.",
      ),
      repairAction: `Repair: ${coordinationRepairs.unresolved}`,
      independentObservable: "The state add-on refused with unresolved-case.",
    }),
    station(causes, {
      ...stationWords,
      commandIdentity: identity,
      causeCode: "DOMAIN_SWITCH_STATE_UNAVAILABLE",
      trigger: "The switch state folder cannot take a change.",
      guidance: switchHandoff(
        skill,
        "The switch state folder cannot take a change.",
      ),
      repairAction: `Repair: ${coordinationRepairs.unavailable}`,
      independentObservable: "The state add-on refused the transaction.",
    }),
    station(causes, { ...runtimeStationWords, commandIdentity: identity }),
  ] as const;
}

type SwitchChangingStations<Identity extends string> = ReturnType<
  typeof makeSwitchChangingStations<Identity>
>;

export function switchChangingStations<const Identity extends string>(
  skill: string,
  identity: Identity,
): SwitchChangingStations<Identity> {
  return makeSwitchChangingStations(skill, identity);
}

export function checkRuntimeAndState(
  host: Host,
  action: string,
):
  | { readonly ok: true; readonly stateRoot: string }
  | {
      readonly ok: false;
      readonly causeCode:
        | "DOMAIN_REPORT_STATE_ROOT_INVALID"
        | "DOMAIN_RUNTIME_UNSUPPORTED";
      readonly message: string;
    } {
  if (!runtimeSupported(host.runtimeVersion))
    return {
      ok: false,
      causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
      message: `Bun ${host.runtimeVersion} is not supported; ${action}. Repair: ${runtimeRepair}`,
    };
  if (!host.stateRoot.ok)
    return {
      ok: false,
      causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID",
      message: `${host.stateRoot.variable}: ${host.stateRoot.detail} ${action}. Repair: ${switchRepairs.state}`,
    };
  return { ok: true, stateRoot: host.stateRoot.root };
}

function makeSwitchStatusCommand(skill: string, host: Host) {
  const identity = `${skill}.report.switch.status`;
  return command({
    identity,
    route: ["report", "switch", "status"],
    summary:
      "Show whether skill use recording is on or off, any until date, and why.",
    input: emptySwitchInput,
    capabilities: {},
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: succeeded,
        trigger: "The recording switch state was evaluated.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable:
          "The returned state matches NATHANVALE_SKILLS_RECORDING or switch.json.",
      }),
      station(causes, {
        ...stateStationWords,
        commandIdentity: identity,
        independentObservable: "No state folder was read.",
      }),
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: (_input, context) => {
      if (!runtimeSupported(host.runtimeVersion))
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
          },
          {
            message: `Bun ${host.runtimeVersion} is not supported; status could not be checked. Repair: ${runtimeRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      if (host.recording.kind === "on" || host.recording.kind === "off") {
        const status: SwitchStatus = {
          state: host.recording.kind,
          until: null,
          reason: "variable",
          ignoredVariable: null,
        };
        return context.result(
          { commandIdentity: identity, causeCode: succeeded },
          {
            message: statusMessage(status),
            data: statusData(status),
            effects: noEffects,
          },
        );
      }
      const ready = checkRuntimeAndState(host, "Status could not be checked");
      if (!ready.ok)
        return context.result(
          { commandIdentity: identity, causeCode: ready.causeCode },
          { message: ready.message, data: null, effects: noEffects },
        );
      const status = evaluateSwitch(host, ready.stateRoot);
      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: statusMessage(status),
          data: statusData(status),
          effects: noEffects,
        },
      );
    },
  });
}

function makeSwitchPendingCommand(
  skill: string,
  state: SwitchState,
  host: Host,
) {
  const identity = switchPendingIdentity(skill);
  return command({
    identity,
    route: ["report", "switch", "pending"],
    summary:
      "List unfinished recording switch changes and report add writes recorded in state.",
    input: emptySwitchInput,
    capabilities: {},
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: succeeded,
        trigger:
          "The switch state folder was inspected and unfinished changes listed.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Check switch.json in the state root before running report switch on or off again.",
          },
        },
        repairAction: null,
        independentObservable:
          "The data lists unfinished recording switch changes and report add writes.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_SWITCH_STATE_UNAVAILABLE",
        trigger: "The switch state folder is invalid, unreadable or corrupt.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "The recording switch state folder cannot be read.",
            inspect: [
              { kind: "instruction", text: coordinationRepairs.unavailable },
            ],
          },
        },
        repairAction: `Repair: ${coordinationRepairs.unavailable}`,
        independentObservable: "The state add-on could not read its folder.",
      }),
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: (_input, context) => {
      const ready = checkRuntimeAndState(
        host,
        "Pending changes could not be checked",
      );
      if (!ready.ok) {
        const causeCode =
          ready.causeCode === "DOMAIN_RUNTIME_UNSUPPORTED"
            ? "DOMAIN_RUNTIME_UNSUPPORTED"
            : "DOMAIN_SWITCH_STATE_UNAVAILABLE";
        const message =
          ready.causeCode === "DOMAIN_RUNTIME_UNSUPPORTED"
            ? ready.message
            : `${host.stateRoot.ok ? "" : `${host.stateRoot.variable}: ${host.stateRoot.detail} `}Repair: ${coordinationRepairs.unavailable}`;
        return context.result(
          { commandIdentity: identity, causeCode },
          { message, data: null, effects: noEffects },
        );
      }
      const inspected = state.report();
      if (!inspected.ok && inspected.reason !== "missing")
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_SWITCH_STATE_UNAVAILABLE",
          },
          {
            message: `Switch state folder could not be read (${inspected.reason}). Repair: ${coordinationRepairs.unavailable}`,
            data: null,
            effects: noEffects,
          },
        );
      const items = inspected.ok
        ? inspected.unfinished.map((item) => ({
            operationId: item.operationId,
            commandIdentity: item.commandIdentity,
            effects: [...item.effects],
          }))
        : [];
      const noun = items.length === 1 ? "change" : "changes";
      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: `${String(items.length)} unfinished recording ${noun}.`,
          data: { unfinished: items },
          effects: noEffects,
        },
      );
    },
  });
}

type SwitchStatusCommand = ReturnType<typeof makeSwitchStatusCommand>;
type SwitchPendingCommand = ReturnType<typeof makeSwitchPendingCommand>;

export function switchStatusCommand(
  skill: string,
  host: Host,
): SwitchStatusCommand {
  return makeSwitchStatusCommand(skill, host);
}

export function switchPendingCommand(
  skill: string,
  state: SwitchState,
  host: Host,
): SwitchPendingCommand {
  return makeSwitchPendingCommand(skill, state, host);
}
