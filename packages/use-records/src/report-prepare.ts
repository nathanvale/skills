import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { runtimeRepair, runtimeSupported } from "./cli-words.ts";
import { gitRunnerFor, stampBuildCommits } from "./git-commits.ts";
import type { Host } from "./host.ts";
import { evaluateSwitch } from "./recording-switch.ts";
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
  pushbacks,
  recordMaxBytes,
  ruleId,
  skillName,
  utf8Bytes,
} from "./use-record.ts";

export type SkillDefinition = {
  readonly skill: string;
  readonly ledger: unknown;
  readonly taskKinds: readonly string[];
  readonly files: readonly string[];
};

type DefinedSkill = {
  readonly skill: ReturnType<typeof skillName> extends infer P
    ? P extends { readonly ok: true; readonly value: infer V }
      ? V
      : never
    : never;
  readonly rules: readonly string[];
};

export function definedSkill(definition: SkillDefinition): DefinedSkill {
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

export const repairs = {
  base: "Pass a full 40-character commit SHA or an unambiguous short SHA to --base (or set NATHANVALE_SKILLS_BASE), then run report add again.",
  state:
    "Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute path, or set HOME, then run report add again.",
  note: `Shorten --note to at most ${String(noteMaxBytes)} UTF-8 bytes, or pass a closer --base so the whole record fits within ${String(recordMaxBytes)} UTF-8 bytes, then run report add again.`,
  gap: "With --outcome gap, pass --gap with its kind and --gap-rule with the rule it concerns (for missing-rule, the nearest rule); with --outcome clean, pass neither.",
  write:
    "Make the records folder named in the message writable by this user, then run report add again.",
} as const;

export type Refusal = {
  readonly causeCode:
    | "DOMAIN_REPORT_BASE_INVALID"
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

type ReportAddInput = OutcomeInput & {
  readonly "--mode": string;
  readonly "--task-kind": string;
  readonly "--rule"?: readonly string[] | undefined;
  readonly "--file"?: readonly string[] | undefined;
  readonly "--pushback": string;
  readonly "--base"?: string | undefined;
};

type SwitchDecision =
  | { readonly kind: "proceed" }
  | { readonly kind: "skip"; readonly reason: string }
  | { readonly kind: "refuse"; readonly refusal: Refusal };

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
      `--note: ${noteText.reason} Nothing was recorded. Repair: ${repairs.note}`,
    );
  if (!host.stateRoot.ok)
    return refusal(
      "DOMAIN_REPORT_STATE_ROOT_INVALID",
      `${host.stateRoot.variable}: ${host.stateRoot.detail} Nothing was recorded. Repair: ${repairs.state}`,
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

export function checkSwitchGate(host: Host): SwitchDecision {
  if (!runtimeSupported(host.runtimeVersion))
    return {
      kind: "refuse",
      refusal: {
        causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
        message: `Bun ${host.runtimeVersion} is not supported; nothing was recorded. Repair: ${runtimeRepair}`,
      },
    };
  if (host.recording.kind === "off")
    return { kind: "skip", reason: "variable" };
  if (host.recording.kind === "on") return { kind: "proceed" };
  if (!host.stateRoot.ok)
    return {
      kind: "refuse",
      refusal: {
        causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID",
        message: `${host.stateRoot.variable}: ${host.stateRoot.detail} Nothing was recorded. Repair: ${repairs.state}`,
      },
    };
  const status = evaluateSwitch(host, host.stateRoot.root);
  return status.state === "off"
    ? { kind: "skip", reason: status.reason }
    : { kind: "proceed" };
}

type BaseSource = "--base" | "NATHANVALE_SKILLS_BASE";

function baseInputFrom(
  input: ReportAddInput,
  host: Host,
): { readonly value: string; readonly source: BaseSource } | null {
  if (input["--base"] !== undefined)
    return { value: input["--base"], source: "--base" };
  if (host.base !== null)
    return { value: host.base, source: "NATHANVALE_SKILLS_BASE" };
  return null;
}

export async function prepareRecord(
  input: ReportAddInput,
  skill: DefinedSkill["skill"],
  host: Host,
  programs: ProgramsCapability,
  parsePath: (value: string) => ParsedPath,
): Promise<
  Checked<{ readonly record: UseRecord; readonly stateRoot: string }>
> {
  const checked = checkedUse(input, host);
  if (!checked.ok) return checked;
  const git =
    host.git ??
    gitRunnerFor(programs, parsePath, host.cwd, host.gitPath, host.envPath);
  const baseInput = baseInputFrom(input, host);
  let commits: UseRecord["commits"] = "unknown";
  if (baseInput !== null) {
    const stamped = await stampBuildCommits(baseInput.value, git);
    if (!stamped.ok)
      return refusal(
        "DOMAIN_REPORT_BASE_INVALID",
        stamped.kind === "ambiguous"
          ? `${baseInput.source} ${stamped.raw} is ambiguous; nothing was recorded. Repair: ${repairs.base}`
          : `${baseInput.source} ${stamped.raw} is not a valid commit base; nothing was recorded. Repair: ${repairs.base}`,
      );
    commits = stamped.commits;
  }
  const time = instant(host.now().toISOString());
  if (!time.ok) throw new Error(time.reason);
  const record: UseRecord = {
    format: 2,
    kind: "build",
    time: time.value,
    session: host.session,
    skill,
    mode: member(input["--mode"], modes),
    taskKind: input["--task-kind"],
    rulesUsed: [...new Set(input["--rule"] ?? [])].toSorted().map(mustRule),
    filesOpened: [...new Set(input["--file"] ?? [])].toSorted(),
    outcome: checked.value.outcome,
    pushback: member(input["--pushback"], pushbacks),
    repository: host.repository,
    commits,
    note: checked.value.noteText,
  };
  const serializedBytes = utf8Bytes(formatUseRecord(record));
  if (serializedBytes > recordMaxBytes)
    return refusal(
      "DOMAIN_REPORT_NOTE_TOO_LONG",
      `The record is ${String(serializedBytes)} UTF-8 bytes; the bound is ${String(recordMaxBytes)}. Nothing was recorded. Repair: ${repairs.note}`,
    );
  return { ok: true, value: { record, stateRoot: checked.value.stateRoot } };
}
