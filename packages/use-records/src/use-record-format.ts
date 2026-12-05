import type {
  Envelope,
  FindingPriority,
  FindingRecord,
  Gap,
  GapKind,
  StampedCommit,
  UseRecord,
} from "./use-record-types.ts";

type GapFile =
  | { readonly kind: "missing-rule"; readonly nearest: string }
  | {
      readonly kind: "wrong-rule" | "unclear" | "not-reached";
      readonly rule: string;
    };

type EnvelopeFile = {
  readonly format: 2;
  readonly time: string;
  readonly session:
    | { readonly kind: "known"; readonly id: string }
    | { readonly kind: "unknown" };
  readonly repository:
    | { readonly kind: "known"; readonly id: string }
    | { readonly kind: "unknown" };
  readonly skill: string;
  readonly note: string;
};

type RecordFileV2 =
  | (EnvelopeFile & {
      readonly kind: "build";
      readonly mode: string;
      readonly taskKind: string;
      readonly rulesUsed: readonly string[];
      readonly filesOpened: readonly string[];
      readonly outcome:
        | { readonly kind: "clean" }
        | { readonly kind: "gap"; readonly gap: GapFile };
      readonly pushback: string;
      readonly commits: readonly string[] | "unknown";
    })
  | (EnvelopeFile & {
      readonly kind: "review";
      readonly reviewed: string;
      readonly cleanRules: readonly string[];
    })
  | (EnvelopeFile & {
      readonly kind: "finding";
      readonly source: "review";
      readonly priority: FindingPriority;
      readonly rule: string;
      readonly gap: GapKind;
      readonly why: string;
      readonly file: string;
      readonly line: number;
      readonly introducedBy: string;
    })
  | (EnvelopeFile & {
      readonly kind: "finding";
      readonly source: "fix";
      readonly priority: FindingPriority;
      readonly rule: string;
      readonly gap: GapKind;
      readonly why: string;
      readonly file: string;
      readonly line: number | "unknown";
      readonly introducedBy: string;
      readonly fixedIn: string;
      readonly finding: string;
      readonly expected: string;
      readonly actual: string;
    });

function gapFile(gap: Gap): GapFile {
  return gap.kind === "missing-rule"
    ? { kind: gap.kind, nearest: gap.nearest.value }
    : { kind: gap.kind, rule: gap.rule.value };
}

function envelopeFile(record: Envelope): EnvelopeFile {
  return {
    format: 2,
    time: record.time.value,
    session:
      record.session.kind === "known"
        ? { kind: "known", id: record.session.id.value }
        : { kind: "unknown" },
    repository:
      record.repository.kind === "known"
        ? { kind: "known", id: record.repository.id.value }
        : { kind: "unknown" },
    skill: record.skill.value,
    note: record.note.value,
  };
}

function stampedValue(commit: StampedCommit): string {
  return commit === "unknown" ? "unknown" : commit.value;
}

function findingFile(record: FindingRecord): RecordFileV2 {
  const base = envelopeFile(record);
  if (record.source === "review")
    return {
      ...base,
      kind: "finding",
      source: "review",
      priority: record.priority,
      rule: record.rule.value,
      gap: record.gap,
      why: record.why.value,
      file: record.file.value,
      line: record.line.value,
      introducedBy: stampedValue(record.introducedBy),
    };
  return {
    ...base,
    kind: "finding",
    source: "fix",
    priority: record.priority,
    rule: record.rule === "none" ? "none" : record.rule.value,
    gap: record.gap,
    why: record.why.value,
    file: record.file === "unknown" ? "unknown" : record.file.value,
    line: record.line === "unknown" ? "unknown" : record.line.value,
    introducedBy: stampedValue(record.introducedBy),
    fixedIn: stampedValue(record.fixedIn),
    finding: record.finding.value,
    expected: record.expected.value,
    actual: record.actual.value,
  };
}

export function recordFile(record: UseRecord): RecordFileV2 {
  switch (record.kind) {
    case "build":
      return {
        format: 2,
        kind: "build",
        time: record.time.value,
        session:
          record.session.kind === "known"
            ? { kind: "known", id: record.session.id.value }
            : { kind: "unknown" },
        skill: record.skill.value,
        mode: record.mode,
        taskKind: record.taskKind,
        rulesUsed: record.rulesUsed.map((rule) => rule.value),
        filesOpened: [...record.filesOpened],
        outcome:
          record.outcome.kind === "clean"
            ? { kind: "clean" }
            : { kind: "gap", gap: gapFile(record.outcome.gap) },
        pushback: record.pushback,
        repository:
          record.repository.kind === "known"
            ? { kind: "known", id: record.repository.id.value }
            : { kind: "unknown" },
        commits:
          record.commits === "unknown"
            ? "unknown"
            : record.commits.map((commit) => commit.value),
        note: record.note.value,
      };
    case "review":
      return {
        ...envelopeFile(record),
        kind: "review",
        reviewed: stampedValue(record.reviewed),
        cleanRules: record.cleanRules.map((rule) => rule.value),
      };
    case "finding":
      return findingFile(record);
    default: {
      const unhandled: never = record;
      return unhandled;
    }
  }
}

export function formatUseRecord(record: UseRecord): string {
  return `${JSON.stringify(recordFile(record), null, 2)}\n`;
}
