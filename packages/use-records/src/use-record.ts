import type {
  BuildRecord,
  Commits,
  Envelope,
  FindingPriority,
  FindingRecord,
  FindingSource,
  FixFindingRecord,
  Gap,
  GapKind,
  LineNumber,
  Note,
  Outcome,
  Parsed,
  ReviewRecord,
  RuleId,
  Sha,
  SourceFile,
  StampedCommit,
  UseRecord,
} from "./use-record-types.ts";
import {
  findingPriorities,
  findingSources,
  findingUrl,
  gapKinds,
  instant,
  lineNumber,
  modes,
  nonEmptyNote,
  note,
  pushbacks,
  recordKinds,
  repositoryId,
  ruleId,
  sessionId,
  sha,
  skillName,
  skillPathPattern,
  sourceFile,
  wordPattern,
} from "./use-record-types.ts";

export { formatUseRecord, recordFile } from "./use-record-format.ts";
export type {
  BuildRecord,
  Commits,
  FindingPriority,
  FindingRecord,
  FixFindingRecord,
  Gap,
  GapKind,
  Instant,
  LineNumber,
  Note,
  Outcome,
  Parsed,
  RepositoryRef,
  ReviewFindingRecord,
  ReviewRecord,
  RuleId,
  SessionRef,
  Sha,
  SkillName,
  SourceFile,
  StampedCommit,
  UseRecord,
} from "./use-record-types.ts";
export {
  allPriorities,
  findingSources,
  findingUrl,
  gapKinds,
  instant,
  lineNumber,
  maxLineNumber,
  modes,
  nonEmptyNote,
  note,
  noteMaxBytes,
  pushbacks,
  recordKinds,
  recordMaxBytes,
  repositoryId,
  ruleId,
  sessionId,
  sha,
  skillName,
  sourceFile,
  utf8Bytes,
} from "./use-record-types.ts";

export type RecordProblem = "unparseable" | "unknown-format";

export type ParsedRecord<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly problem: RecordProblem;
      readonly field?: string;
    };

const unparseable: ParsedRecord<never> = { ok: false, problem: "unparseable" };

function unparseableField(fieldName: string): ParsedRecord<never> {
  return { ok: false, problem: "unparseable", field: fieldName };
}

function field(source: object, key: string): unknown {
  return Object.hasOwn(source, key) ? Reflect.get(source, key) : undefined;
}

function objectOf(value: unknown): object | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : null;
}

function text(source: object, key: string): string | null {
  const value = field(source, key);
  return typeof value === "string" ? value : null;
}

function oneOf<T extends string>(
  value: string | null,
  members: readonly T[],
): T | null {
  return members.find((member) => member === value) ?? null;
}

function parsedOrNull<T>(parsed: Parsed<T> | null): T | null {
  return parsed?.ok === true ? parsed.value : null;
}

function brandedOrNull<T>(
  source: object,
  key: string,
  brand: (text: string) => Parsed<T>,
): T | null {
  const value = text(source, key);
  return value === null ? null : parsedOrNull(brand(value));
}

function ruleList(value: unknown): readonly RuleId[] | null {
  if (!Array.isArray(value)) return null;
  const rules: RuleId[] = [];
  for (const item of value) {
    const rule = typeof item === "string" ? parsedOrNull(ruleId(item)) : null;
    if (rule === null) return null;
    rules.push(rule);
  }
  return rules;
}

function pathList(value: unknown): readonly string[] | null {
  if (!Array.isArray(value)) return null;
  const paths: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !skillPathPattern.test(item)) return null;
    paths.push(item);
  }
  return paths;
}

function knownOrUnknown<T>(
  value: unknown,
  brand: (text: string) => Parsed<T>,
):
  | { readonly kind: "known"; readonly id: T }
  | { readonly kind: "unknown" }
  | null {
  const source = objectOf(value);
  if (source === null) return null;
  const kind = text(source, "kind");
  if (kind === "unknown") return { kind: "unknown" };
  if (kind !== "known") return null;
  const id = brandedOrNull(source, "id", brand);
  return id === null ? null : { kind: "known", id };
}

function parseGap(value: unknown): Gap | null {
  const source = objectOf(value);
  if (source === null) return null;
  const kind = oneOf(text(source, "kind"), gapKinds);
  if (kind === "missing-rule") {
    const nearest = brandedOrNull(source, "nearest", ruleId);
    return nearest === null ? null : { kind, nearest };
  }
  if (kind === null) return null;
  const rule = brandedOrNull(source, "rule", ruleId);
  return rule === null ? null : { kind, rule };
}

function parseOutcome(value: unknown): Outcome | null {
  const source = objectOf(value);
  if (source === null) return null;
  const kind = text(source, "kind");
  if (kind === "clean") return { kind: "clean" };
  if (kind !== "gap") return null;
  const gap = parseGap(field(source, "gap"));
  return gap === null ? null : { kind: "gap", gap };
}

function parseCommits(value: unknown): Commits | null {
  if (value === "unknown") return "unknown";
  if (!Array.isArray(value)) return null;
  const commits: Sha[] = [];
  for (const item of value) {
    const commit = typeof item === "string" ? parsedOrNull(sha(item)) : null;
    if (commit === null) return null;
    commits.push(commit);
  }
  return commits;
}

function parseStampedCommit(value: unknown): StampedCommit | null {
  if (value === "unknown") return "unknown";
  return typeof value === "string" ? parsedOrNull(sha(value)) : null;
}

function parseFixFile(value: unknown): SourceFile | "unknown" | null {
  if (value === "unknown") return "unknown";
  return typeof value === "string" ? parsedOrNull(sourceFile(value)) : null;
}

function parseFixLine(value: unknown): LineNumber | "unknown" | null {
  if (value === "unknown") return "unknown";
  return typeof value === "number" ? parsedOrNull(lineNumber(value)) : null;
}

function parseTaskKind(source: object): string | null {
  const value = text(source, "taskKind");
  return value !== null && wordPattern.test(value) ? value : null;
}

type ParsedPart<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly field: string };

function parseEnvelope(source: object): ParsedPart<Envelope> {
  const time = brandedOrNull(source, "time", instant);
  if (time === null) return { ok: false, field: "time" };
  const session = knownOrUnknown(field(source, "session"), sessionId);
  if (session === null) return { ok: false, field: "session" };
  const skill = brandedOrNull(source, "skill", skillName);
  if (skill === null) return { ok: false, field: "skill" };
  const repository = knownOrUnknown(field(source, "repository"), repositoryId);
  if (repository === null) return { ok: false, field: "repository" };
  const noteText = brandedOrNull(source, "note", note);
  if (noteText === null) return { ok: false, field: "note" };
  return {
    ok: true,
    value: { format: 2, time, session, repository, skill, note: noteText },
  };
}

function parseBuildBody(
  source: object,
  envelope: Envelope,
  commits: Commits,
): ParsedRecord<BuildRecord> {
  if (envelope.skill.value === "none") return unparseableField("skill");
  const mode = oneOf(text(source, "mode"), modes);
  if (mode === null) return unparseableField("mode");
  const taskKind = parseTaskKind(source);
  if (taskKind === null) return unparseableField("taskKind");
  const rulesUsed = ruleList(field(source, "rulesUsed"));
  if (rulesUsed === null) return unparseableField("rulesUsed");
  const filesOpened = pathList(field(source, "filesOpened"));
  if (filesOpened === null) return unparseableField("filesOpened");
  const outcome = parseOutcome(field(source, "outcome"));
  if (outcome === null) return unparseableField("outcome");
  const pushback = oneOf(text(source, "pushback"), pushbacks);
  if (pushback === null) return unparseableField("pushback");
  return {
    ok: true,
    value: {
      ...envelope,
      kind: "build",
      mode,
      taskKind,
      rulesUsed,
      filesOpened,
      outcome,
      pushback,
      commits,
    },
  };
}

function parseReviewBody(
  source: object,
  envelope: Envelope,
): ParsedRecord<ReviewRecord> {
  if (envelope.skill.value === "none") return unparseableField("skill");
  const reviewed = parseStampedCommit(field(source, "reviewed"));
  if (reviewed === null) return unparseableField("reviewed");
  const cleanRules = ruleList(field(source, "cleanRules"));
  if (cleanRules === null) return unparseableField("cleanRules");
  return {
    ok: true,
    value: { ...envelope, kind: "review", reviewed, cleanRules },
  };
}

function parseFindingCommon(source: object): ParsedPart<{
  readonly source: FindingSource;
  readonly priority: FindingPriority;
  readonly gap: GapKind;
  readonly why: Note;
  readonly introducedBy: StampedCommit;
}> {
  const findingSource = oneOf(text(source, "source"), findingSources);
  if (findingSource === null) return { ok: false, field: "source" };
  const priority = oneOf(text(source, "priority"), findingPriorities);
  if (priority === null) return { ok: false, field: "priority" };
  const gap = oneOf(text(source, "gap"), gapKinds);
  if (gap === null) return { ok: false, field: "gap" };
  const why = brandedOrNull(source, "why", nonEmptyNote);
  if (why === null) return { ok: false, field: "why" };
  const introducedBy = parseStampedCommit(field(source, "introducedBy"));
  if (introducedBy === null) return { ok: false, field: "introducedBy" };
  return {
    ok: true,
    value: { source: findingSource, priority, gap, why, introducedBy },
  };
}

function parseFixFindingBody(
  source: object,
  envelope: Envelope,
  common: {
    readonly priority: FindingPriority;
    readonly gap: GapKind;
    readonly why: Note;
    readonly introducedBy: StampedCommit;
  },
): ParsedRecord<FixFindingRecord> {
  const rawRule = text(source, "rule");
  let parsedRule: RuleId | "none";
  if (envelope.skill.value === "none") {
    if (rawRule !== "none") return unparseableField("rule");
    parsedRule = "none";
  } else {
    const checked = rawRule === null ? null : parsedOrNull(ruleId(rawRule));
    if (checked === null) return unparseableField("rule");
    parsedRule = checked;
  }
  const file = parseFixFile(field(source, "file"));
  if (file === null) return unparseableField("file");
  const line = parseFixLine(field(source, "line"));
  if (line === null) return unparseableField("line");
  const fixedIn = parseStampedCommit(field(source, "fixedIn"));
  if (fixedIn === null) return unparseableField("fixedIn");
  const finding = brandedOrNull(source, "finding", findingUrl);
  if (finding === null) return unparseableField("finding");
  const expected = brandedOrNull(source, "expected", nonEmptyNote);
  if (expected === null) return unparseableField("expected");
  const actual = brandedOrNull(source, "actual", nonEmptyNote);
  if (actual === null) return unparseableField("actual");
  return {
    ok: true,
    value: {
      ...envelope,
      kind: "finding",
      source: "fix",
      priority: common.priority,
      rule: parsedRule,
      gap: common.gap,
      why: common.why,
      file,
      line,
      introducedBy: common.introducedBy,
      fixedIn,
      finding,
      expected,
      actual,
    },
  };
}

function parseFindingBody(
  source: object,
  envelope: Envelope,
): ParsedRecord<FindingRecord> {
  const common = parseFindingCommon(source);
  if (!common.ok) return unparseableField(common.field);
  if (common.value.source === "fix")
    return parseFixFindingBody(source, envelope, common.value);
  if (envelope.skill.value === "none") return unparseableField("skill");
  const rule = brandedOrNull(source, "rule", ruleId);
  if (rule === null) return unparseableField("rule");
  const file = brandedOrNull(source, "file", sourceFile);
  if (file === null) return unparseableField("file");
  const rawLine = field(source, "line");
  const line =
    typeof rawLine === "number" ? parsedOrNull(lineNumber(rawLine)) : null;
  if (line === null) return unparseableField("line");
  return {
    ok: true,
    value: {
      ...envelope,
      kind: "finding",
      source: "review",
      priority: common.value.priority,
      rule,
      gap: common.value.gap,
      why: common.value.why,
      file,
      line,
      introducedBy: common.value.introducedBy,
    },
  };
}

function parseFormatOne(source: object): ParsedRecord<UseRecord> {
  const envelope = parseEnvelope(source);
  if (!envelope.ok) return unparseableField(envelope.field);
  return parseBuildBody(source, envelope.value, "unknown");
}

function parseFormatTwo(source: object): ParsedRecord<UseRecord> {
  const kind = field(source, "kind");
  if (typeof kind !== "string") return unparseableField("kind");
  const recordKind = oneOf(kind, recordKinds);
  if (recordKind === null)
    return { ok: false, problem: "unknown-format", field: "kind" };
  const envelope = parseEnvelope(source);
  if (!envelope.ok) return unparseableField(envelope.field);
  switch (recordKind) {
    case "build": {
      const commits = parseCommits(field(source, "commits"));
      if (commits === null) return unparseableField("commits");
      return parseBuildBody(source, envelope.value, commits);
    }
    case "review":
      return parseReviewBody(source, envelope.value);
    case "finding":
      return parseFindingBody(source, envelope.value);
    default: {
      const unhandled: never = recordKind;
      return unhandled;
    }
  }
}

function parseJsonObject(raw: string): object | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return objectOf(parsed);
}

export function parseFormatTwoUseRecord(raw: string): ParsedRecord<UseRecord> {
  const source = parseJsonObject(raw);
  if (source === null) return unparseable;
  const format = field(source, "format");
  if (format !== 2)
    return typeof format === "number"
      ? { ok: false, problem: "unknown-format" }
      : unparseableField("format");
  return parseFormatTwo(source);
}

export function parseUseRecord(raw: string): ParsedRecord<UseRecord> {
  const source = parseJsonObject(raw);
  if (source === null) return unparseable;
  const format = field(source, "format");
  if (format === 1) return parseFormatOne(source);
  if (format === 2) return parseFormatTwo(source);
  return typeof format === "number"
    ? { ok: false, problem: "unknown-format" }
    : unparseableField("format");
}
