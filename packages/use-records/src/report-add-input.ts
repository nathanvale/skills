import {
  allPriorities,
  findingSources,
  gapKinds,
  maxLineNumber,
  modes,
  noteMaxBytes,
  pushbacks,
  recordKinds,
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

function makeReportAddInput(
  taskKinds: readonly string[],
  rules: readonly string[],
) {
  const ruleChoices = [...rules, "none"] as const;
  return {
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
        choices: taskKinds,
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
  } as const;
}

export function reportAddInput(
  taskKinds: readonly string[],
  rules: readonly string[],
): ReturnType<typeof makeReportAddInput> {
  return makeReportAddInput(taskKinds, rules);
}
