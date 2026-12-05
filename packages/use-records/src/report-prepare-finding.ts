import type { GitRunner } from "./git-commits.ts";
import { blameReviewFinding, stampFixFinding } from "./git-commits.ts";
import type { Host } from "./host.ts";
import type { Checked, ReportAddInput } from "./report-prepare-shared.ts";
import {
  firstPresent,
  member,
  mustInstant,
  mustRule,
  mustSkill,
  refusal,
  repairs,
} from "./report-prepare-shared.ts";
import type {
  FindingPriority,
  FindingRecord,
  GapKind,
  Note,
  SkillName,
} from "./use-record.ts";
import {
  findingUrl,
  gapKinds,
  lineNumber,
  nonEmptyNote,
  sourceFile,
} from "./use-record.ts";

function checkNoteField(
  option: "--why" | "--expected" | "--actual",
  raw: string | undefined,
): Checked<Note> {
  if (raw === undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `${option} is required on this finding; nothing was recorded. Repair: ${repairs.input}`,
    );
  const parsed = nonEmptyNote(raw);
  if (parsed.ok) return { ok: true, value: parsed.value };
  return raw.trim().length === 0
    ? refusal(
        "DOMAIN_REPORT_INPUT_INVALID",
        `${option} must not be empty; nothing was recorded. Repair: ${repairs.input}`,
      )
    : refusal(
        "DOMAIN_REPORT_NOTE_TOO_LONG",
        `${option}: ${parsed.reason} Nothing was recorded. Repair: ${repairs.note}`,
      );
}

const findingForbidden: readonly (keyof ReportAddInput)[] = [
  "--mode",
  "--task-kind",
  "--outcome",
  "--gap-rule",
  "--pushback",
  "--base",
  "--clean-rule",
];

type CommonFinding = {
  readonly source: "review" | "fix";
  readonly priority: FindingPriority;
  readonly gap: GapKind;
  readonly why: Note;
  readonly singleRule: string;
};

function checkCommonFinding(input: ReportAddInput): Checked<CommonFinding> {
  const unexpected = firstPresent(input, findingForbidden);
  if (unexpected !== null)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `${unexpected} is not allowed on --kind finding; nothing was recorded. Repair: ${repairs.input}`,
    );
  const source = input["--source"];
  if (source !== "review" && source !== "fix")
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--kind finding needs --source review or fix; nothing was recorded. Repair: ${repairs.input}`,
    );
  const priority = input["--priority"];
  if (priority === undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--kind finding needs --priority P0 or P1; nothing was recorded. Repair: ${repairs.input}`,
    );
  if (priority === "P2" || priority === "P3")
    return refusal(
      "DOMAIN_REPORT_PRIORITY_MINOR",
      `--priority ${priority}: minor findings are not recorded; nothing was recorded. Repair: ${repairs.priority}`,
    );
  const gap = input["--gap"];
  if (gap === undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--kind finding needs --gap; nothing was recorded. Repair: ${repairs.input}`,
    );
  const why = checkNoteField("--why", input["--why"]);
  if (!why.ok) return why;
  const rules = input["--rule"] ?? [];
  if (rules.length !== 1 || rules[0] === undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--kind finding needs exactly one --rule; nothing was recorded. Repair: ${repairs.input}`,
    );
  return {
    ok: true,
    value: {
      source,
      priority: member(priority, ["P0", "P1"] as const),
      gap: member(gap, gapKinds),
      why: why.value,
      singleRule: rules[0],
    },
  };
}

async function prepareReviewFinding(
  input: ReportAddInput,
  common: CommonFinding,
  skill: SkillName,
  noteText: Note,
  host: Host,
  git: GitRunner,
): Promise<Checked<FindingRecord>> {
  if (input["--introduced-by"] !== undefined)
    return refusal(
      "DOMAIN_REPORT_STAMPED_FIELD",
      `--introduced-by is stamped by git blame and cannot be typed on a review finding; nothing was recorded. Repair: ${repairs.stamped}`,
    );
  if (input["--skill"] !== undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--skill none is accepted only with --kind finding --source fix --rule none; nothing was recorded. Repair: ${repairs.none}`,
    );
  const extra = firstPresent(input, ["--finding", "--expected", "--actual"]);
  if (extra !== null)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `${extra} is only for --source fix findings; nothing was recorded. Repair: ${repairs.input}`,
    );
  if (common.singleRule === "none")
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--rule none is accepted only with --kind finding --source fix --skill none; nothing was recorded. Repair: ${repairs.none}`,
    );
  const files = input["--file"] ?? [];
  if (files.length !== 1 || files[0] === undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--source review finding needs one --file; nothing was recorded. Repair: ${repairs.input}`,
    );
  const file = sourceFile(files[0]);
  if (!file.ok)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--file: ${file.reason} Nothing was recorded. Repair: ${repairs.input}`,
    );
  const rawLine = input["--line"];
  if (rawLine === undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--source review finding needs --line; nothing was recorded. Repair: ${repairs.input}`,
    );
  const line = lineNumber(rawLine);
  if (!line.ok)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--line: ${line.reason} Nothing was recorded. Repair: ${repairs.input}`,
    );
  const introducedBy = await blameReviewFinding(file.value, line.value, git);
  return {
    ok: true,
    value: {
      format: 2,
      kind: "finding",
      source: "review",
      time: mustInstant(host),
      session: host.session,
      repository: host.repository,
      skill,
      note: noteText,
      priority: common.priority,
      rule: mustRule(common.singleRule),
      gap: common.gap,
      why: common.why,
      file: file.value,
      line: line.value,
      introducedBy,
    },
  };
}

function checkFixInputs(
  input: ReportAddInput,
  singleRule: string,
): Checked<{
  readonly isNoneSkill: boolean;
  readonly finding: ReturnType<typeof findingUrl> extends infer P
    ? P extends { readonly ok: true; readonly value: infer V }
      ? V
      : never
    : never;
  readonly expected: Note;
  readonly actual: Note;
}> {
  const stampedOption = firstPresent(input, ["--file", "--line"]);
  if (stampedOption !== null)
    return refusal(
      "DOMAIN_REPORT_STAMPED_FIELD",
      `${stampedOption} is stamped from the fix diff and cannot be typed on a fix finding; nothing was recorded. Repair: ${repairs.stamped}`,
    );
  const isNoneSkill = input["--skill"] === "none";
  if (isNoneSkill !== (singleRule === "none"))
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      isNoneSkill
        ? `--rule must be none when --skill none is passed; nothing was recorded. Repair: ${repairs.none}`
        : `--rule none requires --skill none on a fix finding; nothing was recorded. Repair: ${repairs.none}`,
    );
  const rawFinding = input["--finding"];
  if (rawFinding === undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--source fix finding needs --finding; nothing was recorded. Repair: ${repairs.input}`,
    );
  const url = findingUrl(rawFinding);
  if (!url.ok)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--finding: ${url.reason} Nothing was recorded. Repair: ${repairs.input}`,
    );
  const expected = checkNoteField("--expected", input["--expected"]);
  if (!expected.ok) return expected;
  const actual = checkNoteField("--actual", input["--actual"]);
  if (!actual.ok) return actual;
  return {
    ok: true,
    value: {
      isNoneSkill,
      finding: url.value,
      expected: expected.value,
      actual: actual.value,
    },
  };
}

function introducedByMessage(
  kind: "ambiguous" | "malformed" | "self-commit",
  raw: string,
): string {
  switch (kind) {
    case "ambiguous":
      return `--introduced-by ${raw} is ambiguous; nothing was recorded. Repair: ${repairs.introducedBy}`;
    case "self-commit":
      return `--introduced-by ${raw} names HEAD (the fix commit itself); nothing was recorded. Repair: ${repairs.introducedBy}`;
    case "malformed":
      return `--introduced-by ${raw} is not a valid commit; nothing was recorded. Repair: ${repairs.introducedBy}`;
  }
}

async function prepareFixFinding(
  input: ReportAddInput,
  common: CommonFinding,
  skill: SkillName,
  noteText: Note,
  host: Host,
  git: GitRunner,
): Promise<Checked<FindingRecord>> {
  const checked = checkFixInputs(input, common.singleRule);
  if (!checked.ok) return checked;
  const stamped = await stampFixFinding(input["--introduced-by"] ?? null, git);
  if (!stamped.ok) {
    if (stamped.kind === "stamped")
      return refusal(
        "DOMAIN_REPORT_STAMPED_FIELD",
        `--introduced-by cannot override git blame when blame found the introducing commit; nothing was recorded. Repair: ${repairs.stampedIntroducedBy}`,
      );
    return refusal(
      "DOMAIN_REPORT_INTRODUCED_BY_INVALID",
      introducedByMessage(stamped.kind, stamped.raw),
    );
  }
  const { isNoneSkill, finding, expected, actual } = checked.value;
  return {
    ok: true,
    value: {
      format: 2,
      kind: "finding",
      source: "fix",
      time: mustInstant(host),
      session: host.session,
      repository: host.repository,
      skill: isNoneSkill ? mustSkill("none") : skill,
      note: noteText,
      priority: common.priority,
      rule: isNoneSkill ? "none" : mustRule(common.singleRule),
      gap: common.gap,
      why: common.why,
      file: stamped.file,
      line: stamped.line,
      introducedBy: stamped.introducedBy,
      fixedIn: stamped.fixedIn,
      finding,
      expected,
      actual,
    },
  };
}

export async function prepareFindingRecord(
  input: ReportAddInput,
  skill: SkillName,
  noteText: Note,
  host: Host,
  git: GitRunner,
): Promise<Checked<FindingRecord>> {
  const common = checkCommonFinding(input);
  if (!common.ok) return common;
  return common.value.source === "review"
    ? prepareReviewFinding(input, common.value, skill, noteText, host, git)
    : prepareFixFinding(input, common.value, skill, noteText, host, git);
}
