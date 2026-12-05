import { command, station } from "agent-cli-kernel";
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
import type { CalendarDate, SwitchStatus } from "./recording-switch.ts";
import {
  calendarDate,
  evaluateSwitch,
  melbourneToday,
  statusData,
  statusMessage,
  switchRepairs,
  writeSwitchFile,
} from "./recording-switch.ts";

const emptyInput = {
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
  trigger: "The state root folder or switch.json could not be written.",
  guidance: { next: { kind: "instruction", text: switchRepairs.write } },
  repairAction: `Repair: ${switchRepairs.write}`,
  independentObservable: "switch.json was not updated.",
} as const;

type SwitchRefusal = {
  readonly causeCode:
    | "DOMAIN_REPORT_STATE_ROOT_INVALID"
    | "DOMAIN_REPORT_WRITE_FAILED"
    | "DOMAIN_RUNTIME_UNSUPPORTED"
    | "DOMAIN_SWITCH_UNTIL_INVALID";
  readonly message: string;
};

type CheckedUntil =
  | { readonly ok: true; readonly until: CalendarDate | null }
  | { readonly ok: false; readonly refusal: SwitchRefusal };

function checkUntil(rawUntil: string | undefined, now: Date): CheckedUntil {
  if (rawUntil === undefined) return { ok: true, until: null };
  const parsed = calendarDate(rawUntil);
  if (!parsed.ok) {
    return {
      ok: false,
      refusal: {
        causeCode: "DOMAIN_SWITCH_UNTIL_INVALID",
        message: `--until: ${parsed.reason} Nothing was written. Repair: ${switchRepairs.until}`,
      },
    };
  }
  const today = melbourneToday(now);
  if (parsed.value.value < today.value) {
    return {
      ok: false,
      refusal: {
        causeCode: "DOMAIN_SWITCH_UNTIL_INVALID",
        message: `--until ${parsed.value.value} is already past in Australia/Melbourne (today is ${today.value}); nothing was written. Repair: ${switchRepairs.until}`,
      },
    };
  }
  return { ok: true, until: parsed.value };
}

function checkRuntimeAndState(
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
  if (!runtimeSupported(host.runtimeVersion)) {
    return {
      ok: false,
      causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
      message: `Bun ${host.runtimeVersion} is not supported; ${action}. Repair: ${runtimeRepair}`,
    };
  }
  if (!host.stateRoot.ok) {
    return {
      ok: false,
      causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID",
      message: `${host.stateRoot.variable}: ${host.stateRoot.detail} ${action}. Repair: ${switchRepairs.state}`,
    };
  }
  return { ok: true, stateRoot: host.stateRoot.root };
}

function persistSwitch(
  host: Host,
  action: string,
  file:
    | {
        readonly format: 1;
        readonly state: "on";
        readonly until: CalendarDate | null;
      }
    | { readonly format: 1; readonly state: "off" },
):
  | {
      readonly ok: true;
      readonly path: string;
      readonly warning: string | null;
    }
  | {
      readonly ok: false;
      readonly causeCode:
        | "DOMAIN_REPORT_STATE_ROOT_INVALID"
        | "DOMAIN_REPORT_WRITE_FAILED"
        | "DOMAIN_RUNTIME_UNSUPPORTED";
      readonly message: string;
    } {
  const ready = checkRuntimeAndState(host, action);
  if (!ready.ok) return ready;
  const written = writeSwitchFile(ready.stateRoot, file, host);
  if (written.kind === "failed") {
    return {
      ok: false,
      causeCode: "DOMAIN_REPORT_WRITE_FAILED",
      message: `Could not write switch.json in ${ready.stateRoot} (${written.detail}); switch was not changed. Repair: ${switchRepairs.write}`,
    };
  }
  return {
    ok: true,
    path: written.path,
    warning:
      written.kind === "written-unconfirmed"
        ? `Directory sync failed (${written.detail}); durability was not confirmed.`
        : null,
  };
}

function makeSwitchOnCommand(skill: string, host: Host) {
  const identity = `${skill}.report.switch.on`;
  return command({
    identity,
    route: ["report", "switch", "on"],
    summary:
      "Turn skill use recording on, optionally until an inclusive YYYY-MM-DD date in Australia/Melbourne time.",
    input: {
      ...emptyInput,
      options: [
        {
          name: "--until",
          aliases: [],
          summary:
            "Optional inclusive end date in YYYY-MM-DD (Australia/Melbourne).",
          required: false,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 0,
            maxLength: 64,
            choices: null,
            pattern: null,
          },
        },
      ],
    },
    capabilities: {},
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: succeeded,
        trigger: "The recording switch file was written as on.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable:
          "switch.json in the state root records state on.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_SWITCH_UNTIL_INVALID",
        trigger:
          "--until is not a real YYYY-MM-DD calendar date or is already past in Australia/Melbourne.",
        guidance: { next: { kind: "instruction", text: switchRepairs.until } },
        repairAction: `Repair: ${switchRepairs.until}`,
        independentObservable: "switch.json was not written or changed.",
      }),
      station(causes, {
        ...stateStationWords,
        commandIdentity: identity,
        independentObservable: "switch.json was not written.",
      }),
      station(causes, { ...writeStationWords, commandIdentity: identity }),
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: (input, context) => {
      if (!runtimeSupported(host.runtimeVersion)) {
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
          },
          {
            message: `Bun ${host.runtimeVersion} is not supported; switch was not changed. Repair: ${runtimeRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      }
      const checkedUntil = checkUntil(input["--until"], host.now());
      if (!checkedUntil.ok) {
        return context.result(
          {
            commandIdentity: identity,
            causeCode: checkedUntil.refusal.causeCode,
          },
          {
            message: checkedUntil.refusal.message,
            data: null,
            effects: noEffects,
          },
        );
      }
      const persisted = persistSwitch(host, "Nothing was written", {
        format: 1,
        state: "on",
        until: checkedUntil.until,
      });
      if (!persisted.ok) {
        return context.result(
          { commandIdentity: identity, causeCode: persisted.causeCode },
          { message: persisted.message, data: null, effects: noEffects },
        );
      }
      const untilValue =
        checkedUntil.until === null ? null : checkedUntil.until.value;
      const baseMessage =
        untilValue === null
          ? "Recording switch is on."
          : `Recording switch is on until ${untilValue} (Australia/Melbourne).`;
      if (persisted.warning !== null) {
        return context.result(
          { commandIdentity: identity, causeCode: succeeded },
          {
            message: `${baseMessage} Warning: ${persisted.warning}`,
            data: {
              state: "on",
              until: untilValue,
              path: persisted.path,
              warning: persisted.warning,
            },
            effects: noEffects,
          },
        );
      }
      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: baseMessage,
          data: { state: "on", until: untilValue, path: persisted.path },
          effects: noEffects,
        },
      );
    },
  });
}

function makeSwitchOffCommand(skill: string, host: Host) {
  const identity = `${skill}.report.switch.off`;
  return command({
    identity,
    route: ["report", "switch", "off"],
    summary:
      "Turn skill use recording off in the shared recording switch file.",
    input: emptyInput,
    capabilities: {},
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: succeeded,
        trigger: "The recording switch file was written as off.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable:
          "switch.json in the state root records state off.",
      }),
      station(causes, {
        ...stateStationWords,
        commandIdentity: identity,
        independentObservable: "switch.json was not written.",
      }),
      station(causes, { ...writeStationWords, commandIdentity: identity }),
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: (_input, context) => {
      const persisted = persistSwitch(host, "switch was not changed", {
        format: 1,
        state: "off",
      });
      if (!persisted.ok) {
        return context.result(
          { commandIdentity: identity, causeCode: persisted.causeCode },
          { message: persisted.message, data: null, effects: noEffects },
        );
      }
      if (persisted.warning !== null) {
        return context.result(
          { commandIdentity: identity, causeCode: succeeded },
          {
            message: `Recording switch is off. Warning: ${persisted.warning}`,
            data: {
              state: "off",
              path: persisted.path,
              warning: persisted.warning,
            },
            effects: noEffects,
          },
        );
      }
      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: "Recording switch is off.",
          data: { state: "off", path: persisted.path },
          effects: noEffects,
        },
      );
    },
  });
}

function makeSwitchStatusCommand(skill: string, host: Host) {
  const identity = `${skill}.report.switch.status`;
  return command({
    identity,
    route: ["report", "switch", "status"],
    summary:
      "Show whether skill use recording is on or off, any until date, and why.",
    input: emptyInput,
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
      if (!runtimeSupported(host.runtimeVersion)) {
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
      }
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
      if (!ready.ok) {
        return context.result(
          { commandIdentity: identity, causeCode: ready.causeCode },
          { message: ready.message, data: null, effects: noEffects },
        );
      }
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

type SwitchOnCommand = ReturnType<typeof makeSwitchOnCommand>;
type SwitchOffCommand = ReturnType<typeof makeSwitchOffCommand>;
type SwitchStatusCommand = ReturnType<typeof makeSwitchStatusCommand>;

export function switchOnCommand(skill: string, host: Host): SwitchOnCommand {
  return makeSwitchOnCommand(skill, host);
}

export function switchOffCommand(skill: string, host: Host): SwitchOffCommand {
  return makeSwitchOffCommand(skill, host);
}

export function switchStatusCommand(
  skill: string,
  host: Host,
): SwitchStatusCommand {
  return makeSwitchStatusCommand(skill, host);
}
