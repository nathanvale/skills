import type { CauseTable } from "agent-cli-kernel";
import { command, commonCauses, contractFor, station } from "agent-cli-kernel";
import { join } from "node:path";
import type { Host } from "./host.ts";
import { recordLog } from "./record-log.ts";
import { parseRuleLedger } from "./rule-ledger.ts";
import type {
  Gap,
  GapKind,
  Note,
  Outcome,
  RuleId,
  UseRecord,
} from "./use-record.ts";
import {
  formatUseRecord,
  gapKinds,
  instant,
  modes,
  note,
  noteMaxBytes,
  parseUseRecord,
  pushbacks,
  recordFile,
  recordMaxBytes,
  ruleId,
  skillName,
} from "./use-record.ts";

type SkillDefinition = {
  readonly skill: string;
  readonly ledger: unknown;
  readonly taskKinds: readonly string[];
  readonly files: readonly string[];
};

const refusedRow = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "next",
} as const;

const useRecordCauses = {
  ...commonCauses,
  DOMAIN_REPORT_GAP_MISSING: refusedRow,
  DOMAIN_REPORT_GAP_UNEXPECTED: refusedRow,
  DOMAIN_REPORT_NOTE_TOO_LONG: refusedRow,
  DOMAIN_REPORT_STATE_ROOT_INVALID: refusedRow,
  DOMAIN_REPORT_WRITE_FAILED: refusedRow,
  DOMAIN_RUNTIME_UNSUPPORTED: refusedRow,
} as const satisfies CauseTable;

const causes = useRecordCauses;

const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

const stationWords = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;

const succeeded = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const supportedBunMajor = "1";

const runtimeRepair = `Run this CLI with Bun ${supportedBunMajor}.x, the version the skills repository pins in package.json devEngines.`;

function runtimeSupported(version: string): boolean {
  return version.split(".")[0] === supportedBunMajor;
}

const runtimeStationWords = {
  ...stationWords,
  causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
  trigger: "The CLI runs on a Bun major version other than the pinned one.",
  guidance: { next: { kind: "instruction", text: runtimeRepair } },
  repairAction: `Repair: ${runtimeRepair}`,
  independentObservable: "The Bun version's major part differs from 1.",
} as const;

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

function definedSkill(definition: SkillDefinition) {
  const skill = skillName(definition.skill);
  const ledger = parseRuleLedger(definition.ledger);
  if (!skill.ok) throw new Error(skill.reason);
  if (!ledger.ok) throw new Error(ledger.reason);
  return { skill: skill.value, rules: ledger.value.active };
}

function mustRule(text: string): RuleId {
  const parsed = ruleId(text);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

function gapOf(kind: GapKind, rule: RuleId): Gap {
  return kind === "missing-rule" ? { kind, nearest: rule } : { kind, rule };
}

function member<T extends string>(value: string, members: readonly T[]): T {
  const found = members.find((item) => item === value);
  if (found === undefined) throw new Error(`${value} is not declared.`);
  return found;
}

function compactTime(time: string): string {
  return time.replaceAll(":", "-").replaceAll(".", "-");
}

const repairs = {
  state:
    "Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute path, or set HOME, then run report add again.",
  note: `Shorten --note to at most ${String(noteMaxBytes)} UTF-8 bytes, then run report add again.`,
  gap: "With --outcome gap, pass --gap with its kind and --gap-rule with the rule it concerns (for missing-rule, the nearest rule); with --outcome clean, pass neither.",
  write:
    "Make the records folder named in the message writable by this user, then run report add again.",
} as const;

type Refusal = {
  readonly causeCode:
    | "DOMAIN_REPORT_GAP_MISSING"
    | "DOMAIN_REPORT_GAP_UNEXPECTED"
    | "DOMAIN_REPORT_NOTE_TOO_LONG"
    | "DOMAIN_REPORT_STATE_ROOT_INVALID"
    | "DOMAIN_REPORT_WRITE_FAILED"
    | "DOMAIN_RUNTIME_UNSUPPORTED";
  readonly message: string;
};

type Checked<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly refusal: Refusal };

type OutcomeInput = {
  readonly "--outcome": string;
  readonly "--gap"?: string | undefined;
  readonly "--gap-rule"?: string | undefined;
  readonly "--note"?: string | undefined;
};

function refusal<T>(
  causeCode: Refusal["causeCode"],
  message: string,
): Checked<T> {
  return { ok: false, refusal: { causeCode, message } };
}

function outcomeOf(input: OutcomeInput): Checked<Outcome> {
  const gap = input["--gap"];
  const rule = input["--gap-rule"];
  if (input["--outcome"] === "clean")
    return gap === undefined && rule === undefined
      ? { ok: true, value: { kind: "clean" } }
      : refusal(
          "DOMAIN_REPORT_GAP_UNEXPECTED",
          `--outcome clean takes neither --gap nor --gap-rule; nothing was recorded. Repair: ${repairs.gap}`,
        );
  if (gap === undefined)
    return refusal(
      "DOMAIN_REPORT_GAP_MISSING",
      `--outcome gap needs --gap; nothing was recorded. Repair: ${repairs.gap}`,
    );
  if (rule === undefined)
    return refusal(
      "DOMAIN_REPORT_GAP_MISSING",
      `--outcome gap needs --gap-rule; nothing was recorded. Repair: ${repairs.gap}`,
    );
  return {
    ok: true,
    value: { kind: "gap", gap: gapOf(member(gap, gapKinds), mustRule(rule)) },
  };
}

function checkedUse(
  input: OutcomeInput,
  host: Host,
  words: typeof repairs,
): Checked<{
  readonly outcome: Outcome;
  readonly noteText: Note;
  readonly stateRoot: string;
}> {
  if (!runtimeSupported(host.runtimeVersion))
    return refusal(
      "DOMAIN_RUNTIME_UNSUPPORTED",
      `Bun ${host.runtimeVersion} is not supported; nothing was recorded. Repair: ${runtimeRepair}`,
    );
  const outcome = outcomeOf(input);
  if (!outcome.ok) return outcome;
  const noteText = note(input["--note"] ?? "");
  if (!noteText.ok)
    return refusal(
      "DOMAIN_REPORT_NOTE_TOO_LONG",
      `--note: ${noteText.reason} Nothing was recorded. Repair: ${words.note}`,
    );
  if (!host.stateRoot.ok)
    return refusal(
      "DOMAIN_REPORT_STATE_ROOT_INVALID",
      `${host.stateRoot.variable}: ${host.stateRoot.detail} Nothing was recorded. Repair: ${words.state}`,
    );
  return {
    ok: true,
    value: {
      outcome: outcome.value,
      noteText: noteText.value,
      stateRoot: host.stateRoot.root,
    },
  };
}

function reportAddCommand(definition: SkillDefinition, host: Host) {
  const { skill, rules } = definedSkill(definition);
  const identity = `${skill.value}.report.add`;
  const { state: stateRepair, note: noteRepair, gap: gapRepair } = repairs;
  const writeRepair = repairs.write;
  return command({
    identity,
    route: ["report", "add"],
    summary: `Record one use of ${skill.value}: its mode, task kind, rules used, files opened, outcome and pushback. The CLI stamps time, session and repository.`,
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
      ],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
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
        causeCode: "DOMAIN_REPORT_NOTE_TOO_LONG",
        trigger: `--note is longer than ${String(noteMaxBytes)} UTF-8 bytes.`,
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
    run: (input, context) => {
      const refuse = (refusal: Refusal) =>
        context.result(
          { commandIdentity: identity, causeCode: refusal.causeCode },
          { message: refusal.message, data: null, effects: noEffects },
        );
      const checked = checkedUse(input, host, repairs);
      if (!checked.ok) return refuse(checked.refusal);
      const { outcome, noteText, stateRoot } = checked.value;
      const time = instant(host.now().toISOString());
      if (!time.ok) throw new Error(time.reason);
      const record: UseRecord = {
        format: 1,
        time: time.value,
        session: host.session,
        skill,
        mode: member(input["--mode"], modes),
        taskKind: input["--task-kind"],
        rulesUsed: [...new Set(input["--rule"] ?? [])].toSorted().map(mustRule),
        filesOpened: [...new Set(input["--file"] ?? [])].toSorted(),
        outcome,
        pushback: member(input["--pushback"], pushbacks),
        repository: host.repository,
        note: noteText,
      };
      const folder = recordsFolder(stateRoot, skill.value);
      const appended = recordLog({
        root: folder,
        format: formatUseRecord,
        parse: parseUseRecord,
        maxBytes: recordMaxBytes,
        files: host.files,
      }).append(record, `${compactTime(time.value.value)}-${host.newId()}`);
      if (appended.kind === "failed")
        return refuse({
          causeCode: "DOMAIN_REPORT_WRITE_FAILED",
          message: `Could not write a record in ${folder} (${appended.detail}); no record was added. Repair: ${repairs.write}`,
        });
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

function recordsFolder(stateRoot: string, skill: string): string {
  return join(stateRoot, skill, "records");
}

type ReportContract = ReturnType<typeof contractFor>;

export function reportCli(
  definition: SkillDefinition,
  host: Host,
): ReportContract {
  return contractFor({
    cli: definition.skill,
    causes,
    commands: [reportAddCommand(definition, host)],
    installedAddons: [],
  });
}
