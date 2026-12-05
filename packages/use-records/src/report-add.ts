import type { ParsedPath } from "agent-cli-kernel";
import { command, station } from "agent-cli-kernel";
import {
  causes,
  noEffects,
  recordsFolder,
  runtimeStationWords,
  stationWords,
  succeeded,
} from "./cli-words.ts";
import type { Host } from "./host.ts";
import { recordLog } from "./record-log.ts";
import type { Refusal, SkillDefinition } from "./report-prepare.ts";
import {
  checkSwitchGate,
  definedSkill,
  prepareRecord,
  repairs,
} from "./report-prepare.ts";
import {
  formatUseRecord,
  gapKinds,
  modes,
  noteMaxBytes,
  parseUseRecord,
  pushbacks,
  recordFile,
  recordMaxBytes,
} from "./use-record.ts";

function stringOption<
  const Name extends string,
  const Required extends boolean,
  const Repeatable extends boolean,
>(
  name: Name,
  summary: string,
  shape: {
    readonly required: Required;
    readonly repeatable: Repeatable;
    readonly choices: readonly string[] | null;
    readonly minLength?: number;
    readonly maxLength?: number;
  },
) {
  return {
    name,
    aliases: [],
    summary,
    required: shape.required,
    repeatable: shape.repeatable,
    value: {
      kind: "string",
      minLength: shape.minLength ?? 1,
      maxLength: shape.maxLength ?? 64,
      choices: shape.choices === null ? null : [...shape.choices],
      pattern: null,
    },
  } as const;
}

function compactTime(time: string): string {
  return time.replaceAll(":", "-").replaceAll(".", "-");
}

export function reportAddCommand(
  definition: SkillDefinition,
  host: Host,
  parsePath: (value: string) => ParsedPath,
): ReturnType<typeof makeReportAddCommand> {
  return makeReportAddCommand(definition, host, parsePath);
}

function makeReportAddCommand(
  definition: SkillDefinition,
  host: Host,
  parsePath: (value: string) => ParsedPath,
) {
  const { skill, rules } = definedSkill(definition);
  const identity = `${skill.value}.report.add`;
  const {
    base: baseRepair,
    state: stateRepair,
    note: noteRepair,
    gap: gapRepair,
  } = repairs;
  const writeRepair = repairs.write;
  return command({
    identity,
    route: ["report", "add"],
    summary: `Record one use of ${skill.value}: its mode, task kind, rules used, files opened, outcome and pushback. The CLI stamps time, session, repository and commits.`,
    input: {
      arguments: [],
      options: [
        stringOption("--mode", "The mode this use ran in.", {
          required: true,
          repeatable: false,
          choices: modes,
        }),
        stringOption("--task-kind", "What kind of work this use was.", {
          required: true,
          repeatable: false,
          choices: definition.taskKinds,
        }),
        stringOption("--rule", "A rule id this use applied; repeat it.", {
          required: false,
          repeatable: true,
          choices: rules,
        }),
        stringOption(
          "--file",
          "A file of the skill this use opened; repeat it.",
          {
            required: false,
            repeatable: true,
            choices: definition.files,
          },
        ),
        stringOption("--outcome", "clean, or gap when the skill fell short.", {
          required: true,
          repeatable: false,
          choices: ["clean", "gap"],
        }),
        stringOption("--gap", "With --outcome gap: how the skill fell short.", {
          required: false,
          repeatable: false,
          choices: gapKinds,
        }),
        stringOption(
          "--gap-rule",
          "With --outcome gap: the rule the gap concerns; for missing-rule, the nearest rule.",
          { required: false, repeatable: false, choices: rules },
        ),
        stringOption(
          "--pushback",
          "disagreed when the person or reviewer disagreed with the skill's advice; otherwise none.",
          { required: true, repeatable: false, choices: pushbacks },
        ),
        stringOption(
          "--note",
          `One plain sentence about this use, at most ${String(noteMaxBytes)} UTF-8 bytes; no code, secrets or paths.`,
          {
            required: false,
            repeatable: false,
            choices: null,
            minLength: 0,
            maxLength: noteMaxBytes * 4,
          },
        ),
        stringOption(
          "--base",
          "Starting commit SHA (full or unambiguous short) for stamping commits; overrides NATHANVALE_SKILLS_BASE.",
          {
            required: false,
            repeatable: false,
            choices: null,
            minLength: 1,
            maxLength: 128,
          },
        ),
      ],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: { programs: true },
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: succeeded,
        trigger:
          "The use record was written and renamed into the records folder.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable: "One new record file in the records folder.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "RECORDING_OFF",
        trigger:
          "Recording is off (by environment variable, switch file, expired until date, or a missing or unreadable switch file).",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable: "No record file or records folder was created.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_GAP_MISSING",
        trigger: "--outcome gap was given without --gap or without --gap-rule.",
        guidance: { next: { kind: "instruction", text: gapRepair } },
        repairAction: `Repair: ${gapRepair}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_GAP_UNEXPECTED",
        trigger: "--outcome clean was given with --gap or --gap-rule.",
        guidance: { next: { kind: "instruction", text: gapRepair } },
        repairAction: `Repair: ${gapRepair}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_BASE_INVALID",
        trigger:
          "--base or NATHANVALE_SKILLS_BASE is malformed, names a non-commit object, or is an ambiguous short SHA.",
        guidance: { next: { kind: "instruction", text: baseRepair } },
        repairAction: `Repair: ${baseRepair}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_NOTE_TOO_LONG",
        trigger: `--note is longer than ${String(noteMaxBytes)} UTF-8 bytes, or the stamped record exceeds the ${String(recordMaxBytes)}-byte cap (records are never truncated).`,
        guidance: { next: { kind: "instruction", text: noteRepair } },
        repairAction: `Repair: ${noteRepair}`,
        independentObservable: "The records folder gained no file.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID",
        trigger:
          "NATHANVALE_SKILLS_STATE_HOME is relative, or no absolute state folder can be found.",
        guidance: { next: { kind: "instruction", text: stateRepair } },
        repairAction: `Repair: ${stateRepair}`,
        independentObservable: "No records folder was created.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_WRITE_FAILED",
        trigger: "The records folder or the record file could not be written.",
        guidance: { next: { kind: "instruction", text: writeRepair } },
        repairAction: `Repair: ${writeRepair}`,
        independentObservable: "The records folder gained no record file.",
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
      if (gate.kind === "skip")
        return context.result(
          { commandIdentity: identity, causeCode: "RECORDING_OFF" },
          {
            message: `Recording is off (${gate.reason}); skipped.`,
            data: { outcome: "skipped", cause: "RECORDING_OFF" },
            effects: noEffects,
          },
        );
      const prepared = await prepareRecord(
        input,
        skill,
        host,
        context.programs,
        parsePath,
      );
      if (!prepared.ok) return refuse(prepared.refusal);
      const { record, stateRoot } = prepared.value;
      const folder = recordsFolder(stateRoot, skill.value);
      const appended = recordLog({
        root: folder,
        format: formatUseRecord,
        parse: parseUseRecord,
        maxBytes: recordMaxBytes,
        files: host.files,
      }).append(record, `${compactTime(record.time.value)}-${host.newId()}`);
      if (appended.kind === "failed")
        return refuse({
          causeCode: "DOMAIN_REPORT_WRITE_FAILED",
          message: `Could not write a record in ${folder} (${appended.detail}); no record was added. Repair: ${repairs.write}`,
        });
      if (appended.kind === "appended-unconfirmed") {
        const warning = `Directory sync failed (${appended.detail}); durability was not confirmed. Do not retry report add.`;
        return context.result(
          { commandIdentity: identity, causeCode: succeeded },
          {
            message: `Recorded this ${skill.value} use in ${appended.path}. Warning: ${warning}`,
            data: {
              path: appended.path,
              record: recordFile(record),
              warning,
            },
            effects: noEffects,
          },
        );
      }
      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: `Recorded this ${skill.value} use in ${appended.path}.`,
          data: { path: appended.path, record: recordFile(record) },
          effects: noEffects,
        },
      );
    },
  });
}
