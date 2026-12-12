import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { runtimeRepair, runtimeSupported } from "./cli-words.ts";
import type { GitRunner } from "./git-commits.ts";
import {
  gitRunnerFor,
  stampBuildCommits,
  stampReviewCommit,
} from "./git-commits.ts";
import type { Host } from "./host.ts";
import { evaluateSwitch } from "./recording-switch.ts";
import { prepareFindingRecord } from "./report-prepare-finding.ts";
import type {
  Checked,
  Refusal,
  ReportAddInput,
} from "./report-prepare-shared.ts";
import {
  firstPresent,
  member,
  mustInstant,
  mustRule,
  refusal,
  repairs,
} from "./report-prepare-shared.ts";
import { parseRuleLedger } from "./rule-ledger.ts";
import type {
  BuildRecord,
  Gap,
  GapKind,
  Note,
  Outcome,
  ReviewRecord,
  RuleId,
  SkillName,
  UseRecord,
} from "./use-record.ts";
import {
  formatUseRecord,
  gapKinds,
  modes,
  note,
  pushbacks,
  recordMaxBytes,
  skillName,
  utf8Bytes,
} from "./use-record.ts";

export type { Refusal } from "./report-prepare-shared.ts";
export { repairs } from "./report-prepare-shared.ts";

export type SkillDefinition = {
  readonly skill: string;
  readonly ledger: unknown;
  readonly taskKinds: readonly string[];
  readonly files: readonly string[];
};

type DefinedSkill = {
  readonly skill: SkillName;
  readonly rules: readonly string[];
};

export function definedSkill(definition: SkillDefinition): DefinedSkill {
  const skill = skillName(definition.skill);
  const ledger = parseRuleLedger(definition.ledger);
  if (!skill.ok) throw new Error(skill.reason);
  if (!ledger.ok) throw new Error(ledger.reason);
  return { skill: skill.value, rules: ledger.value.active };
}

function gapOf(kind: GapKind, rule: RuleId): Gap {
  return kind === "missing-rule" ? { kind, nearest: rule } : { kind, rule };
}

type SwitchDecision =
  | { readonly kind: "proceed" }
  | {
      readonly kind: "skip";
      readonly reason: string;
      readonly stateRoot: string;
    }
  | { readonly kind: "refuse"; readonly refusal: Refusal };

function outcomeOf(
  outcome: string,
  gap: string | undefined,
  rule: string | undefined,
): Checked<Outcome> {
  if (outcome === "clean")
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

function stateRootRefusal(
  stateRoot: Extract<Host["stateRoot"], { readonly ok: false }>,
): Refusal {
  return {
    causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID",
    message: `${stateRoot.variable}: ${stateRoot.detail} Nothing was recorded. Repair: ${repairs.state}`,
  };
}

function checkCommonHost(
  input: ReportAddInput,
  host: Host,
): Checked<{ readonly noteText: Note; readonly stateRoot: string }> {
  if (!runtimeSupported(host.runtimeVersion))
    return refusal(
      "DOMAIN_RUNTIME_UNSUPPORTED",
      `Bun ${host.runtimeVersion} is not supported; nothing was recorded. Repair: ${runtimeRepair}`,
    );
  const noteText = note(input["--note"] ?? "");
  if (!noteText.ok)
    return refusal(
      "DOMAIN_REPORT_NOTE_TOO_LONG",
      `--note: ${noteText.reason} Nothing was recorded. Repair: ${repairs.note}`,
    );
  if (!host.stateRoot.ok)
    return { ok: false, refusal: stateRootRefusal(host.stateRoot) };
  return {
    ok: true,
    value: { noteText: noteText.value, stateRoot: host.stateRoot.root },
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
  if (host.recording.kind === "on") return { kind: "proceed" };
  if (!host.stateRoot.ok)
    return { kind: "refuse", refusal: stateRootRefusal(host.stateRoot) };
  const stateRoot = host.stateRoot.root;
  if (host.recording.kind === "off")
    return { kind: "skip", reason: "variable", stateRoot };
  const status = evaluateSwitch(host, stateRoot);
  return status.state === "off"
    ? { kind: "skip", reason: status.reason, stateRoot }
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

const buildForbidden: readonly (keyof ReportAddInput)[] = [
  "--clean-rule",
  "--source",
  "--priority",
  "--why",
  "--line",
  "--finding",
  "--expected",
  "--actual",
];

type CheckedBuildInputs = {
  readonly mode: BuildRecord["mode"];
  readonly taskKind: string;
  readonly rulesUsed: readonly RuleId[];
  readonly filesOpened: readonly string[];
  readonly outcome: Outcome;
  readonly pushback: BuildRecord["pushback"];
};

function requireBuildOption(
  option: "--mode" | "--task-kind" | "--outcome" | "--pushback",
  value: string | undefined,
): Checked<string> {
  return value === undefined
    ? refusal(
        "DOMAIN_REPORT_INPUT_INVALID",
        `--kind build needs ${option}; nothing was recorded. Repair: ${repairs.input}`,
      )
    : { ok: true, value };
}

function checkBuildInputs(
  input: ReportAddInput,
  definition: SkillDefinition,
): Checked<CheckedBuildInputs> {
  if (input["--introduced-by"] !== undefined)
    return refusal(
      "DOMAIN_REPORT_STAMPED_FIELD",
      `--introduced-by is not allowed on --kind build; nothing was recorded. Repair: ${repairs.stamped}`,
    );
  if (input["--skill"] !== undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--skill none is accepted only with --kind finding --source fix --rule none; nothing was recorded. Repair: ${repairs.none}`,
    );
  const unexpected = firstPresent(input, buildForbidden);
  if (unexpected !== null)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `${unexpected} is not allowed on --kind build; nothing was recorded. Repair: ${repairs.input}`,
    );
  const mode = requireBuildOption("--mode", input["--mode"]);
  if (!mode.ok) return mode;
  const taskKind = requireBuildOption("--task-kind", input["--task-kind"]);
  if (!taskKind.ok) return taskKind;
  const rawOutcome = requireBuildOption("--outcome", input["--outcome"]);
  if (!rawOutcome.ok) return rawOutcome;
  const pushback = requireBuildOption("--pushback", input["--pushback"]);
  if (!pushback.ok) return pushback;

  const rawRules = input["--rule"] ?? [];
  if (rawRules.includes("none"))
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--rule none is accepted only with --kind finding --source fix --skill none; nothing was recorded. Repair: ${repairs.none}`,
    );
  const allowedFiles = new Set(definition.files);
  const rawFiles = input["--file"] ?? [];
  const badFile = rawFiles.find((file) => !allowedFiles.has(file));
  if (badFile !== undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--file ${badFile} must be one of: ${definition.files.join(", ")}. Nothing was recorded. Repair: ${repairs.input}`,
    );
  const outcome = outcomeOf(
    rawOutcome.value,
    input["--gap"],
    input["--gap-rule"],
  );
  if (!outcome.ok) return outcome;
  return {
    ok: true,
    value: {
      mode: member(mode.value, modes),
      taskKind: taskKind.value,
      rulesUsed: [...new Set(rawRules)].toSorted().map(mustRule),
      filesOpened: [...new Set(rawFiles)].toSorted(),
      outcome: outcome.value,
      pushback: member(pushback.value, pushbacks),
    },
  };
}

async function prepareBuildRecord(
  input: ReportAddInput,
  definition: SkillDefinition,
  skill: SkillName,
  noteText: Note,
  host: Host,
  git: GitRunner,
): Promise<Checked<BuildRecord>> {
  const checked = checkBuildInputs(input, definition);
  if (!checked.ok) return checked;
  const baseInput = baseInputFrom(input, host);
  let commits: BuildRecord["commits"] = "unknown";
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
  return {
    ok: true,
    value: {
      format: 2,
      kind: "build",
      time: mustInstant(host),
      session: host.session,
      skill,
      ...checked.value,
      repository: host.repository,
      commits,
      note: noteText,
    },
  };
}

const reviewForbidden: readonly (keyof ReportAddInput)[] = [
  "--mode",
  "--task-kind",
  "--rule",
  "--file",
  "--outcome",
  "--gap",
  "--gap-rule",
  "--pushback",
  "--base",
  "--source",
  "--priority",
  "--why",
  "--line",
  "--finding",
  "--expected",
  "--actual",
];

async function prepareReviewRecord(
  input: ReportAddInput,
  skill: SkillName,
  noteText: Note,
  host: Host,
  git: GitRunner,
): Promise<Checked<ReviewRecord>> {
  if (input["--introduced-by"] !== undefined)
    return refusal(
      "DOMAIN_REPORT_STAMPED_FIELD",
      `--introduced-by is not allowed on --kind review; nothing was recorded. Repair: ${repairs.stamped}`,
    );
  if (input["--skill"] !== undefined)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `--skill none is accepted only with --kind finding --source fix --rule none; nothing was recorded. Repair: ${repairs.none}`,
    );
  const unexpected = firstPresent(input, reviewForbidden);
  if (unexpected !== null)
    return refusal(
      "DOMAIN_REPORT_INPUT_INVALID",
      `${unexpected} is not allowed on --kind review; nothing was recorded. Repair: ${repairs.input}`,
    );
  const reviewed = await stampReviewCommit(git);
  return {
    ok: true,
    value: {
      format: 2,
      kind: "review",
      time: mustInstant(host),
      session: host.session,
      repository: host.repository,
      skill,
      note: noteText,
      reviewed,
      cleanRules: [...new Set(input["--clean-rule"] ?? [])]
        .toSorted()
        .map(mustRule),
    },
  };
}

export async function prepareRecord(
  input: ReportAddInput,
  definition: SkillDefinition,
  skill: SkillName,
  host: Host,
  programs: ProgramsCapability,
  parsePath: (value: string) => ParsedPath,
): Promise<
  Checked<{ readonly record: UseRecord; readonly stateRoot: string }>
> {
  const checked = checkCommonHost(input, host);
  if (!checked.ok) return checked;
  const git =
    host.git ??
    gitRunnerFor(programs, parsePath, host.cwd, host.gitPath, host.envPath);
  const kind = input["--kind"] ?? "build";
  const built: Checked<UseRecord> =
    kind === "review"
      ? await prepareReviewRecord(
          input,
          skill,
          checked.value.noteText,
          host,
          git,
        )
      : kind === "finding"
        ? await prepareFindingRecord(
            input,
            skill,
            checked.value.noteText,
            host,
            git,
          )
        : await prepareBuildRecord(
            input,
            definition,
            skill,
            checked.value.noteText,
            host,
            git,
          );
  if (!built.ok) return built;
  const serializedBytes = utf8Bytes(formatUseRecord(built.value));
  if (serializedBytes > recordMaxBytes)
    return refusal(
      "DOMAIN_REPORT_NOTE_TOO_LONG",
      `The record is ${String(serializedBytes)} UTF-8 bytes; the bound is ${String(recordMaxBytes)}. Nothing was recorded. Repair: ${repairs.note}`,
    );
  return {
    ok: true,
    value: { record: built.value, stateRoot: checked.value.stateRoot },
  };
}
