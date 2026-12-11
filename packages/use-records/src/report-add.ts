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
  allPriorities,
  findingSources,
  formatUseRecord,
  gapKinds,
  maxLineNumber,
  modes,
  noteMaxBytes,
  parseUseRecord,
  pushbacks,
  recordFile,
  recordKinds,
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
  const ruleChoices = [...rules, "none"] as const;
  return command({
    identity,
    route: ["report", "add"],
    summary: `Record one ${skill.value} build, review or finding record. The CLI stamps time, session, repository, commits and blame.`,
    input: {
      arguments: [],
      options: [
        stringOption(
          "--kind",
          "Record kind: build (default), review or finding.",
          { required: false, repeatable: false, choices: recordKinds },
        ),
        stringOption("--mode", "Build: the mode this use ran in.", {
          required: false,
          repeatable: false,
          choices: modes,
        }),
        stringOption("--task-kind", "Build: what kind of work this use was.", {
          required: false,
          repeatable: false,
          choices: definition.taskKinds,
        }),
        stringOption(
          "--rule",
          "Build: rule id applied (repeatable). Finding: the rule that should have caught it (or none with --skill none on a fix finding).",
          { required: false, repeatable: true, choices: ruleChoices },
        ),
        stringOption(
          "--file",
          "Build: skill file opened (repeatable). Review finding: repository file path.",
          {
            required: false,
            repeatable: true,
            choices: null,
            minLength: 1,
            maxLength: 1024,
          },
        ),
        stringOption(
          "--outcome",
          "Build: clean, or gap when the skill fell short.",
          { required: false, repeatable: false, choices: ["clean", "gap"] },
        ),
        stringOption(
          "--gap",
          "Build (--outcome gap) or finding: how the skill fell short.",
          { required: false, repeatable: false, choices: gapKinds },
        ),
        stringOption(
          "--gap-rule",
          "Build (--outcome gap): the rule the gap concerns; for missing-rule, the nearest rule.",
          { required: false, repeatable: false, choices: rules },
        ),
        stringOption(
          "--pushback",
          "Build: disagreed when the person or reviewer disagreed with the skill's advice; otherwise none.",
          { required: false, repeatable: false, choices: pushbacks },
        ),
        stringOption(
          "--note",
          `One plain sentence about this record, at most ${String(noteMaxBytes)} UTF-8 bytes; no code, secrets or paths.`,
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
          "Build: starting commit SHA (full or unambiguous short) for stamping commits; overrides NATHANVALE_SKILLS_BASE.",
          {
            required: false,
            repeatable: false,
            choices: null,
            minLength: 1,
            maxLength: 128,
          },
        ),
        stringOption(
          "--clean-rule",
          "Review: a rule id checked and found clean; repeat it.",
          { required: false, repeatable: true, choices: rules },
        ),
        stringOption(
          "--source",
          "Finding: review (from a review report) or fix (an escape fixed in HEAD).",
          { required: false, repeatable: false, choices: findingSources },
        ),
        stringOption(
          "--priority",
          "Finding: P0 or P1 (P2 and P3 are refused as minor).",
          { required: false, repeatable: false, choices: allPriorities },
        ),
        stringOption(
          "--why",
          `Finding: one plain line explaining why the rule should have caught it, at most ${String(noteMaxBytes)} UTF-8 bytes.`,
          {
            required: false,
            repeatable: false,
            choices: null,
            minLength: 1,
            maxLength: noteMaxBytes * 4,
          },
        ),
        {
          name: "--line",
          aliases: [],
          summary: "Review finding: 1-based line number in --file at HEAD.",
          required: false,
          repeatable: false,
          value: { kind: "integer", minimum: 1, maximum: maxLineNumber },
        },
        stringOption(
          "--finding",
          "Fix finding: http or https URL of the review thread or report this fix closes.",
          {
            required: false,
            repeatable: false,
            choices: null,
            minLength: 1,
            maxLength: 2048,
          },
        ),
        stringOption(
          "--expected",
          `Fix finding: what should have happened, at most ${String(noteMaxBytes)} UTF-8 bytes.`,
          {
            required: false,
            repeatable: false,
            choices: null,
            minLength: 1,
            maxLength: noteMaxBytes * 4,
          },
        ),
        stringOption(
          "--actual",
          `Fix finding: what actually happened, at most ${String(noteMaxBytes)} UTF-8 bytes.`,
          {
            required: false,
            repeatable: false,
            choices: null,
            minLength: 1,
            maxLength: noteMaxBytes * 4,
          },
        ),
        stringOption(
          "--introduced-by",
          "Fix finding: optional commit SHA when an add-only fix cannot be blamed.",
          {
            required: false,
            repeatable: false,
            choices: null,
            minLength: 1,
            maxLength: 128,
          },
        ),
        stringOption(
          "--skill",
          "Fix finding: pass none with --rule none when no design skill owns the cause.",
          { required: false, repeatable: false, choices: ["none"] },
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
        causeCode: "SUCCESS_RECORDING_OFF",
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
          "NATHANVALE_SKILLS_STATE_HOME is relative, or no absolute state folder can be found.",
        guidance: { next: { kind: "instruction", text: repairs.state } },
        repairAction: `Repair: ${repairs.state}`,
        independentObservable: "No records folder was created.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_REPORT_WRITE_FAILED",
        trigger: "The records folder or the record file could not be written.",
        guidance: { next: { kind: "instruction", text: repairs.write } },
        repairAction: `Repair: ${repairs.write}`,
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
          { commandIdentity: identity, causeCode: "SUCCESS_RECORDING_OFF" },
          {
            message: `Recording is off (${gate.reason}); skipped.`,
            data: { outcome: "skipped", cause: "SUCCESS_RECORDING_OFF" },
            effects: noEffects,
          },
        );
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
      const folder = recordsFolder(stateRoot, record.skill.value);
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
            message: `Recorded this ${record.skill.value} use in ${appended.path}. Warning: ${warning}`,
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
          message: `Recorded this ${record.skill.value} use in ${appended.path}.`,
          data: { path: appended.path, record: recordFile(record) },
          effects: noEffects,
        },
      );
    },
  });
}
