import type { ParsedPath } from "agent-cli-kernel";
import { changing, station } from "agent-cli-kernel";
import {
  causes,
  completed,
  noEffects,
  recordsFolder,
  runtimeStationWords,
  stationWords,
} from "./cli-words.ts";
import type { Host } from "./host.ts";
import { skipRecord, writeRecord } from "./record-write.ts";
import { reportAddInput } from "./report-add-input.ts";
import type { Refusal, SkillDefinition } from "./report-prepare.ts";
import {
  checkSwitchGate,
  definedSkill,
  prepareRecord,
  repairs,
} from "./report-prepare.ts";
import type { SwitchState } from "./report-switch-pending.ts";
import { switchPendingIdentity } from "./report-switch-pending.ts";
import { noteMaxBytes, recordFile, recordMaxBytes } from "./use-record.ts";

function compactTime(time: string): string {
  return time.replaceAll(":", "-").replaceAll(".", "-");
}

function recordHandoff(skill: string, reason: string) {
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

export function reportAddCommand(
  definition: SkillDefinition,
  host: Host,
  parsePath: (value: string) => ParsedPath,
  state: SwitchState,
): ReturnType<typeof makeReportAddCommand> {
  return makeReportAddCommand(definition, host, parsePath, state);
}

function makeReportAddCommand(
  definition: SkillDefinition,
  host: Host,
  parsePath: (value: string) => ParsedPath,
  state: SwitchState,
) {
  const { skill, rules } = definedSkill(definition);
  const identity = `${skill.value}.report.add`;
  return changing({
    identity,
    route: ["report", "add"],
    summary: `Record one ${skill.value} build, review or finding record. The CLI stamps time, session, repository, commits and blame.`,
    input: reportAddInput(definition.taskKinds, rules),
    capabilities: { programs: true },
    effectClass: "repository-local",
    effects: ["record.write"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_REPORT_HELD",
    unresolvedCaseCause: "DOMAIN_REPORT_UNRESOLVED",
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: completed,
        trigger:
          "The use record was written and renamed into the records folder.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable: "One new record file in the records folder.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "SUCCESS_RECORDING_OFF",
        trigger:
          "Recording is off (by environment variable, switch file, expired until date, or a missing or unreadable switch file) and the state folder can journal record.write as not needed.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable:
          "No record file or records folder was created; the state journal marks record.write not needed.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_GAP_MISSING",
        trigger: "--outcome gap was given without --gap or without --gap-rule.",
        guidance: { next: { kind: "instruction", text: repairs.gap } },
        repairAction: `Repair: ${repairs.gap}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_GAP_UNEXPECTED",
        trigger: "--outcome clean was given with --gap or --gap-rule.",
        guidance: { next: { kind: "instruction", text: repairs.gap } },
        repairAction: `Repair: ${repairs.gap}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_BASE_INVALID",
        trigger:
          "--base or NATHANVALE_SKILLS_BASE is malformed, names a non-commit object, or is an ambiguous short SHA.",
        guidance: { next: { kind: "instruction", text: repairs.base } },
        repairAction: `Repair: ${repairs.base}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_INTRODUCED_BY_INVALID",
        trigger:
          "--introduced-by is malformed, names a non-commit object, names HEAD, or is an ambiguous short SHA.",
        guidance: { next: { kind: "instruction", text: repairs.introducedBy } },
        repairAction: `Repair: ${repairs.introducedBy}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_PRIORITY_MINOR",
        trigger: "--priority P2 or P3 was passed on a finding.",
        guidance: { next: { kind: "instruction", text: repairs.priority } },
        repairAction: `Repair: ${repairs.priority}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_STAMPED_FIELD",
        trigger:
          "A tool-stamped option such as --file or --line on a fix finding, --introduced-by on a non-fix record, or --introduced-by on a blameable fix was passed.",
        guidance: { next: { kind: "instruction", text: repairs.stamped } },
        repairAction: `Repair: ${repairs.stamped}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_INPUT_INVALID",
        trigger:
          "A required option for this record kind was missing, an option did not belong to this kind, or a value failed domain validation.",
        guidance: { next: { kind: "instruction", text: repairs.input } },
        repairAction: `Repair: ${repairs.input}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_NOTE_TOO_LONG",
        trigger: `--note, --why, --expected or --actual is longer than ${String(noteMaxBytes)} UTF-8 bytes, or the stamped record exceeds the ${String(recordMaxBytes)}-byte cap (records are never truncated).`,
        guidance: { next: { kind: "instruction", text: repairs.note } },
        repairAction: `Repair: ${repairs.note}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID",
        trigger:
          "NATHANVALE_SKILLS_STATE_HOME is relative, or no absolute state folder can be found; this refuses even with NATHANVALE_SKILLS_RECORDING=off, since a skipped write still needs a state proof.",
        guidance: { next: { kind: "instruction", text: repairs.state } },
        repairAction: `Repair: ${repairs.state}`,
        independentObservable: "No records folder was created.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_WRITE_FAILED",
        trigger:
          "The record write started, but the records folder or the record file could not be written.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "The record write started and failed.",
            inspect: [{ kind: "instruction", text: repairs.write }],
          },
        },
        repairAction: `Repair: ${repairs.write}`,
        independentObservable: "The records folder gained no record file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_UNCONFIRMED",
        trigger:
          "The record write started but its record file could not be confirmed on read-back.",
        guidance: recordHandoff(
          skill.value,
          "The record file could not be confirmed on read-back.",
        ),
        repairAction: `Repair: ${repairs.unconfirmed}`,
        independentObservable:
          "Read-back did not confirm the record file holds the stamped record.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_HELD",
        trigger: "Another report add run holds the lock for this record file.",
        guidance: recordHandoff(
          skill.value,
          "Another report add run is writing this record file.",
        ),
        repairAction: `Repair: ${repairs.held}`,
        independentObservable: "The state add-on refused with held-lock.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_UNRESOLVED",
        trigger: "An earlier write of this record file never finished.",
        guidance: recordHandoff(
          skill.value,
          "An earlier report add write never finished.",
        ),
        repairAction: `Repair: ${repairs.unresolved}`,
        independentObservable: "The state add-on refused with unresolved-case.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_STATE_UNAVAILABLE",
        trigger:
          "The state folder cannot take a record write, or, with recording off, its not-needed journal entry.",
        guidance: recordHandoff(
          skill.value,
          "The state folder cannot take a record write.",
        ),
        repairAction: `Repair: ${repairs.unavailable}`,
        independentObservable: "The state add-on refused the transaction.",
      }),
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: async (input, context) => {
      const refuse = (refusalValue: Refusal) =>
        context.result(
          { commandIdentity: identity, causeCode: refusalValue.causeCode },
          { message: refusalValue.message, data: null, effects: noEffects },
        );
      const gate = checkSwitchGate(host);
      if (gate.kind === "refuse") return refuse(gate.refusal);
      if (gate.kind === "skip") {
        const skipped = await skipRecord(state, context.state, {
          identity,
          skill: skill.value,
          folder: recordsFolder(gate.stateRoot, skill.value),
          name: `${compactTime(host.now().toISOString())}-${host.newId()}`,
        });
        if (skipped.kind === "refused")
          return context.result(
            { commandIdentity: identity, causeCode: skipped.causeCode },
            { message: skipped.message, data: null, effects: noEffects },
          );
        if (skipped.kind === "unconfirmed")
          return context.result(
            {
              commandIdentity: identity,
              causeCode: "DOMAIN_REPORT_UNCONFIRMED",
            },
            {
              message: skipped.message,
              data: null,
              transaction: skipped.proof,
            },
          );
        return context.result(
          { commandIdentity: identity, causeCode: "SUCCESS_RECORDING_OFF" },
          {
            message: `Recording is off (${gate.reason}); skipped.`,
            data: { outcome: "skipped", cause: "SUCCESS_RECORDING_OFF" },
            transaction: skipped.proof,
          },
        );
      }
      const prepared = await prepareRecord(
        input,
        definition,
        skill,
        host,
        context.programs,
        parsePath,
      );
      if (!prepared.ok) return refuse(prepared.refusal);
      const { record, stateRoot } = prepared.value;
      const written = await writeRecord(
        state,
        context.state,
        {
          identity,
          skill: record.skill.value,
          folder: recordsFolder(stateRoot, record.skill.value),
          name: `${compactTime(record.time.value)}-${host.newId()}`,
        },
        record,
        host,
      );
      switch (written.kind) {
        case "refused":
          return context.result(
            { commandIdentity: identity, causeCode: written.causeCode },
            { message: written.message, data: null, effects: noEffects },
          );
        case "unconfirmed":
          return context.result(
            {
              commandIdentity: identity,
              causeCode: "DOMAIN_REPORT_UNCONFIRMED",
            },
            {
              message: written.message,
              data: null,
              transaction: written.proof,
            },
          );
        case "write-failed":
          return context.result(
            {
              commandIdentity: identity,
              causeCode: "DOMAIN_REPORT_WRITE_FAILED",
            },
            {
              message: written.message,
              data: null,
              transaction: written.proof,
            },
          );
        case "written": {
          const recorded = `Recorded this ${record.skill.value} use in ${written.path}.`;
          return context.result(
            { commandIdentity: identity, causeCode: completed },
            written.warning === null
              ? {
                  message: recorded,
                  data: { path: written.path, record: recordFile(record) },
                  transaction: written.proof,
                }
              : {
                  message: `${recorded} Warning: ${written.warning}`,
                  data: {
                    path: written.path,
                    record: recordFile(record),
                    warning: written.warning,
                  },
                  transaction: written.proof,
                },
          );
        }
        default: {
          const unhandled: never = written;
          return unhandled;
        }
      }
    },
  });
}
