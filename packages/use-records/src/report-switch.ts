import type { StateCapability, TransactionProof } from "agent-cli-kernel";
import { changing, station } from "agent-cli-kernel";
import {
  causes,
  completed,
  noEffects,
  runtimeRepair,
  runtimeSupported,
  stationWords,
} from "./cli-words.ts";
import type { Host } from "./host.ts";
import type {
  CalendarDate,
  SwitchFile,
  SwitchWriteResult,
} from "./recording-switch.ts";
import {
  calendarDate,
  melbourneToday,
  switchFileMatches,
  switchRepairs,
  writeSwitchFile,
} from "./recording-switch.ts";
import type { SwitchState } from "./report-switch-pending.ts";
import { transactionRefusal } from "./transaction-refusal.ts";
import {
  checkRuntimeAndState,
  coordinationRepairs,
  emptySwitchInput,
  switchChangingStations,
} from "./report-switch-pending.ts";

type CheckedUntil =
  | { readonly ok: true; readonly until: CalendarDate | null }
  | {
      readonly ok: false;
      readonly refusal: {
        readonly causeCode: "DOMAIN_SWITCH_UNTIL_INVALID";
        readonly message: string;
      };
    };

function checkUntil(rawUntil: string | undefined, now: Date): CheckedUntil {
  if (rawUntil === undefined) return { ok: true, until: null };
  const parsed = calendarDate(rawUntil);
  if (!parsed.ok)
    return {
      ok: false,
      refusal: {
        causeCode: "DOMAIN_SWITCH_UNTIL_INVALID",
        message: `--until: ${parsed.reason} Nothing was written. Repair: ${switchRepairs.until}`,
      },
    };
  const today = melbourneToday(now);
  if (parsed.value.value < today.value)
    return {
      ok: false,
      refusal: {
        causeCode: "DOMAIN_SWITCH_UNTIL_INVALID",
        message: `--until ${parsed.value.value} is already past in Australia/Melbourne (today is ${today.value}); nothing was written. Repair: ${switchRepairs.until}`,
      },
    };
  return { ok: true, until: parsed.value };
}

const switchRefusals = {
  held: { causeCode: "DOMAIN_SWITCH_HELD", repair: coordinationRepairs.held },
  unresolved: {
    causeCode: "DOMAIN_SWITCH_UNRESOLVED",
    repair: coordinationRepairs.unresolved,
  },
  unavailable: {
    causeCode: "DOMAIN_SWITCH_STATE_UNAVAILABLE",
    repair: coordinationRepairs.unavailable,
  },
} as const;

type SwitchChangeOutcome =
  | {
      readonly kind: "completed";
      readonly path: string;
      readonly warning: string | null;
      readonly proof: TransactionProof<"switch.write">;
    }
  | {
      readonly kind: "refused";
      readonly causeCode:
        | "DOMAIN_REPORT_STATE_ROOT_INVALID"
        | "DOMAIN_RUNTIME_UNSUPPORTED"
        | "DOMAIN_SWITCH_HELD"
        | "DOMAIN_SWITCH_UNRESOLVED"
        | "DOMAIN_SWITCH_STATE_UNAVAILABLE";
      readonly message: string;
    }
  | {
      readonly kind: "write-failed";
      readonly message: string;
      readonly proof: TransactionProof<"switch.write">;
    }
  | {
      readonly kind: "unconfirmed";
      readonly message: string;
      readonly proof: TransactionProof<"switch.write">;
    };

async function persistSwitchChange(
  state: SwitchState,
  contextState: StateCapability<"switch.write">,
  identity: string,
  action: string,
  file: SwitchFile,
  host: Host,
): Promise<SwitchChangeOutcome> {
  const ready = checkRuntimeAndState(host, action);
  if (!ready.ok)
    return {
      kind: "refused",
      causeCode: ready.causeCode,
      message: ready.message,
    };
  let written: SwitchWriteResult | undefined;
  const outcome = await state.transaction(
    contextState,
    {
      command: identity,
      scope: {
        resources: [{ resource: "recording-switch", key: ready.stateRoot }],
      },
      facts: {
        state: file.state,
        until:
          file.state === "on" && file.until !== null ? file.until.value : null,
      },
    },
    async (transaction) => {
      await transaction.record(
        "switch.write",
        () => {
          written = writeSwitchFile(ready.stateRoot, file, host);
          return Promise.resolve();
        },
        () =>
          Promise.resolve(
            written !== undefined &&
              (written.kind === "failed" ||
                switchFileMatches(ready.stateRoot, file, host.files)),
          ),
      );
    },
  );
  if (outcome.kind !== "ran") {
    const refused = transactionRefusal(outcome.kind, switchRefusals);
    return {
      kind: "refused",
      causeCode: refused.causeCode,
      message: `Recording switch was not changed (${outcome.kind}). Repair: ${refused.repair}`,
    };
  }
  if (written === undefined || outcome.proof.transactionState !== "completed")
    return {
      kind: "unconfirmed",
      message: `Could not confirm switch.json in ${ready.stateRoot}. Repair: ${coordinationRepairs.unconfirmed}`,
      proof: outcome.proof,
    };
  if (written.kind === "failed")
    return {
      kind: "write-failed",
      message: `Could not write switch.json in ${ready.stateRoot} (${written.detail}); switch was not changed. Repair: ${switchRepairs.write}`,
      proof: outcome.proof,
    };
  return {
    kind: "completed",
    path: written.path,
    warning:
      written.kind === "written-unconfirmed"
        ? `Directory sync failed (${written.detail}); durability was not confirmed.`
        : null,
    proof: outcome.proof,
  };
}

function switchOnSummary(untilValue: string | null, host: Host): string {
  const baseMessage =
    untilValue === null
      ? "Recording switch is on."
      : `Recording switch is on until ${untilValue} (Australia/Melbourne).`;
  return host.recording.kind === "off"
    ? `${baseMessage} Note: NATHANVALE_SKILLS_RECORDING=off is set and keeps recording off.`
    : baseMessage;
}

function formatCompletedMessage(summary: string, warning: string | null) {
  return warning === null ? summary : `${summary} Warning: ${warning}`;
}

type FailedSwitchChange = Exclude<
  SwitchChangeOutcome,
  { readonly kind: "completed" }
>;

type RefusedSwitchCause = Extract<
  FailedSwitchChange,
  { readonly kind: "refused" }
>["causeCode"];

function failedSwitchChange<const Identity extends string, const Result>(
  identity: Identity,
  context: {
    readonly result: {
      (
        selected: {
          readonly commandIdentity: Identity;
          readonly causeCode: RefusedSwitchCause;
        },
        facts: {
          readonly message: string;
          readonly data: null;
          readonly effects: typeof noEffects;
        },
      ): Result;
      (
        selected: {
          readonly commandIdentity: Identity;
          readonly causeCode:
            | "DOMAIN_REPORT_WRITE_FAILED"
            | "DOMAIN_SWITCH_UNCONFIRMED";
        },
        facts: {
          readonly message: string;
          readonly data: null;
          readonly transaction: TransactionProof<"switch.write">;
        },
      ): Result;
    };
  },
  changed: FailedSwitchChange,
): Result {
  switch (changed.kind) {
    case "refused":
      return context.result(
        { commandIdentity: identity, causeCode: changed.causeCode },
        { message: changed.message, data: null, effects: noEffects },
      );
    case "write-failed":
      return context.result(
        { commandIdentity: identity, causeCode: "DOMAIN_REPORT_WRITE_FAILED" },
        { message: changed.message, data: null, transaction: changed.proof },
      );
    case "unconfirmed":
      return context.result(
        { commandIdentity: identity, causeCode: "DOMAIN_SWITCH_UNCONFIRMED" },
        { message: changed.message, data: null, transaction: changed.proof },
      );
    default: {
      const unhandled: never = changed;
      return unhandled;
    }
  }
}

function makeSwitchOnCommand(skill: string, state: SwitchState, host: Host) {
  const identity = `${skill}.report.switch.on`;
  return changing({
    identity,
    route: ["report", "switch", "on"],
    summary:
      "Turn skill use recording on, optionally until an inclusive YYYY-MM-DD date in Australia/Melbourne time.",
    input: {
      ...emptySwitchInput,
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
    effectClass: "repository-local",
    effects: ["switch.write"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_SWITCH_HELD",
    unresolvedCaseCause: "DOMAIN_SWITCH_UNRESOLVED",
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: completed,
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
      ...switchChangingStations(skill, identity),
    ],
    run: async (input, context) => {
      if (!runtimeSupported(host.runtimeVersion))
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
      const checkedUntil = checkUntil(input["--until"], host.now());
      if (!checkedUntil.ok)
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
      const changed = await persistSwitchChange(
        state,
        context.state,
        identity,
        "Nothing was written",
        { format: 1, state: "on", until: checkedUntil.until },
        host,
      );
      if (changed.kind !== "completed")
        return failedSwitchChange(identity, context, changed);
      const untilValue =
        checkedUntil.until === null ? null : checkedUntil.until.value;
      const summary = switchOnSummary(untilValue, host);
      return context.result(
        { commandIdentity: identity, causeCode: completed },
        {
          message: formatCompletedMessage(summary, changed.warning),
          data:
            changed.warning === null
              ? { state: "on", until: untilValue, path: changed.path }
              : {
                  state: "on",
                  until: untilValue,
                  path: changed.path,
                  warning: changed.warning,
                },
          transaction: changed.proof,
        },
      );
    },
  });
}

function makeSwitchOffCommand(skill: string, state: SwitchState, host: Host) {
  const identity = `${skill}.report.switch.off`;
  return changing({
    identity,
    route: ["report", "switch", "off"],
    summary:
      "Turn skill use recording off in the shared recording switch file.",
    input: emptySwitchInput,
    capabilities: {},
    effectClass: "repository-local",
    effects: ["switch.write"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_SWITCH_HELD",
    unresolvedCaseCause: "DOMAIN_SWITCH_UNRESOLVED",
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: completed,
        trigger: "The recording switch file was written as off.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable:
          "switch.json in the state root records state off.",
      }),
      ...switchChangingStations(skill, identity),
    ],
    run: async (_input, context) => {
      const changed = await persistSwitchChange(
        state,
        context.state,
        identity,
        "switch was not changed",
        { format: 1, state: "off" },
        host,
      );
      if (changed.kind !== "completed")
        return failedSwitchChange(identity, context, changed);
      return context.result(
        { commandIdentity: identity, causeCode: completed },
        {
          message: formatCompletedMessage(
            "Recording switch is off.",
            changed.warning,
          ),
          data:
            changed.warning === null
              ? { state: "off", path: changed.path }
              : { state: "off", path: changed.path, warning: changed.warning },
          transaction: changed.proof,
        },
      );
    },
  });
}

type SwitchOnCommand = ReturnType<typeof makeSwitchOnCommand>;
type SwitchOffCommand = ReturnType<typeof makeSwitchOffCommand>;

export function switchOnCommand(
  skill: string,
  state: SwitchState,
  host: Host,
): SwitchOnCommand {
  return makeSwitchOnCommand(skill, state, host);
}

export function switchOffCommand(
  skill: string,
  state: SwitchState,
  host: Host,
): SwitchOffCommand {
  return makeSwitchOffCommand(skill, state, host);
}
