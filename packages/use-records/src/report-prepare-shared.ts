import type { Host } from "./host.ts";
import type { Instant, RuleId, SkillName } from "./use-record.ts";
import {
  instant,
  noteMaxBytes,
  recordMaxBytes,
  ruleId,
  skillName,
} from "./use-record.ts";

export const repairs = {
  base: "Pass a full 40-character commit SHA or an unambiguous short SHA to --base (or set NATHANVALE_SKILLS_BASE), then run report add again.",
  introducedBy:
    "Pass a full 40-character commit SHA or an unambiguous short SHA (not HEAD) to --introduced-by, or omit it to let git blame stamp it.",
  state:
    "Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute path, or set HOME, then run report add again.",
  note: `Shorten --note, --why, --expected or --actual to at most ${String(noteMaxBytes)} UTF-8 bytes, or pass a closer --base so the whole record fits within ${String(recordMaxBytes)} UTF-8 bytes, then run report add again.`,
  gap: "With --outcome gap, pass --gap with its kind and --gap-rule with the rule it concerns (for missing-rule, the nearest rule); with --outcome clean, pass neither.",
  priority:
    "Only P0 and P1 findings are recorded; leave P2 and P3 findings out of records.",
  stamped:
    "Omit stamped fields (--commits, --reviewed, --fixed-in, --time, --session, --file or --line on fix findings, and --introduced-by on non-fix records); the CLI stamps them.",
  stampedIntroducedBy:
    "Git blame found the introducing commit; drop --introduced-by and run report add again.",
  input:
    "Check report add --help for the required and allowed options of --kind build, review or finding, then run report add again.",
  none: "Use --skill none together with --rule none only on --kind finding --source fix.",
  write:
    "Make the records folder named in the message writable by this user, then run report add again.",
  unconfirmed:
    "Run report switch pending to see the operation id, then check the record file named in the message by hand before running report add again.",
  held: "Run report switch pending to see the other report add run, wait for it to end, then run report add again.",
  unresolved:
    "Run report switch pending to inspect the unfinished report add write and check its record file by hand before running report add again.",
  unavailable:
    "Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute writable folder, or set HOME, then run report add again.",
} as const;

export type Refusal = {
  readonly causeCode:
    | "DOMAIN_REPORT_BASE_INVALID"
    | "DOMAIN_REPORT_GAP_MISSING"
    | "DOMAIN_REPORT_GAP_UNEXPECTED"
    | "DOMAIN_REPORT_INPUT_INVALID"
    | "DOMAIN_REPORT_INTRODUCED_BY_INVALID"
    | "DOMAIN_REPORT_NOTE_TOO_LONG"
    | "DOMAIN_REPORT_PRIORITY_MINOR"
    | "DOMAIN_REPORT_STAMPED_FIELD"
    | "DOMAIN_REPORT_STATE_ROOT_INVALID"
    | "DOMAIN_RUNTIME_UNSUPPORTED";
  readonly message: string;
};

export type Checked<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly refusal: Refusal };

export type ReportAddInput = {
  readonly "--kind"?: string | undefined;
  readonly "--mode"?: string | undefined;
  readonly "--task-kind"?: string | undefined;
  readonly "--rule"?: readonly string[] | undefined;
  readonly "--file"?: readonly string[] | undefined;
  readonly "--outcome"?: string | undefined;
  readonly "--gap"?: string | undefined;
  readonly "--gap-rule"?: string | undefined;
  readonly "--pushback"?: string | undefined;
  readonly "--note"?: string | undefined;
  readonly "--base"?: string | undefined;
  readonly "--clean-rule"?: readonly string[] | undefined;
  readonly "--source"?: string | undefined;
  readonly "--priority"?: string | undefined;
  readonly "--why"?: string | undefined;
  readonly "--line"?: number | undefined;
  readonly "--finding"?: string | undefined;
  readonly "--expected"?: string | undefined;
  readonly "--actual"?: string | undefined;
  readonly "--introduced-by"?: string | undefined;
  readonly "--skill"?: string | undefined;
};

export function refusal<T>(
  causeCode: Refusal["causeCode"],
  message: string,
): Checked<T> {
  return { ok: false, refusal: { causeCode, message } };
}

export function firstPresent(
  input: ReportAddInput,
  options: readonly (keyof ReportAddInput)[],
): keyof ReportAddInput | null {
  for (const option of options) {
    const value = input[option];
    if (value !== undefined && (!Array.isArray(value) || value.length > 0))
      return option;
  }
  return null;
}

export function mustRule(text: string): RuleId {
  const parsed = ruleId(text);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

export function mustSkill(text: string): SkillName {
  const parsed = skillName(text);
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

export function mustInstant(host: Host): Instant {
  const parsed = instant(host.now().toISOString());
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

export function member<T extends string>(
  value: string,
  members: readonly T[],
): T {
  const found = members.find((item) => item === value);
  if (found === undefined) throw new Error(`${value} is not declared.`);
  return found;
}
