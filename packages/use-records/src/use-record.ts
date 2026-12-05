const ruleIdBrand: unique symbol = Symbol("ruleId");
const sessionIdBrand: unique symbol = Symbol("sessionId");
const skillNameBrand: unique symbol = Symbol("skillName");
const instantBrand: unique symbol = Symbol("instant");
const noteBrand: unique symbol = Symbol("note");
const repositoryIdBrand: unique symbol = Symbol("repositoryId");
const shaBrand: unique symbol = Symbol("sha");

export type RuleId = { readonly [ruleIdBrand]: true; readonly value: string };
type SessionId = {
  readonly [sessionIdBrand]: true;
  readonly value: string;
};
type SkillName = {
  readonly [skillNameBrand]: true;
  readonly value: string;
};
type Instant = { readonly [instantBrand]: true; readonly value: string };
export type Note = { readonly [noteBrand]: true; readonly value: string };
type RepositoryId = {
  readonly [repositoryIdBrand]: true;
  readonly value: string;
};
export type Sha = { readonly [shaBrand]: true; readonly value: string };
export type Commits = readonly Sha[] | "unknown";

export type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

export const modes = ["steer", "review", "teach"] as const;
type Mode = (typeof modes)[number];

export const gapKinds = [
  "missing-rule",
  "wrong-rule",
  "unclear",
  "not-reached",
] as const;
export type GapKind = (typeof gapKinds)[number];

export const pushbacks = ["none", "disagreed"] as const;
type Pushback = (typeof pushbacks)[number];

export type Gap =
  | { readonly kind: "missing-rule"; readonly nearest: RuleId }
  | { readonly kind: "wrong-rule"; readonly rule: RuleId }
  | { readonly kind: "unclear"; readonly rule: RuleId }
  | { readonly kind: "not-reached"; readonly rule: RuleId };

export type SessionRef =
  | { readonly kind: "known"; readonly id: SessionId }
  | { readonly kind: "unknown" };

export type RepositoryRef =
  | { readonly kind: "known"; readonly id: RepositoryId }
  | { readonly kind: "unknown" };

export type Outcome =
  | { readonly kind: "clean" }
  | { readonly kind: "gap"; readonly gap: Gap };

export type UseRecord = {
  readonly format: 2;
  readonly kind: "build";
  readonly time: Instant;
  readonly session: SessionRef;
  readonly skill: SkillName;
  readonly mode: Mode;
  readonly taskKind: string;
  readonly rulesUsed: readonly RuleId[];
  readonly filesOpened: readonly string[];
  readonly outcome: Outcome;
  readonly pushback: Pushback;
  readonly repository: RepositoryRef;
  readonly commits: Commits;
  readonly note: Note;
};

export const noteMaxBytes = 500;
export const recordMaxBytes = 16_384;

const ruleIdPattern = /^(?:decide|check|row)\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const wordPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sessionIdPattern = /^[A-Za-z0-9._:-]{1,128}$/;
const repositoryIdPattern = /^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/;
const skillPathPattern = /^[A-Za-z0-9-]+(?:\/[A-Za-z0-9-]+)*\.(?:md|html)$/;
const instantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const shaPattern = /^[0-9a-f]{40}$/;

function refused<T>(reason: string): Parsed<T> {
  return { ok: false, reason };
}

export function ruleId(text: string): Parsed<RuleId> {
  return text.length <= 64 && ruleIdPattern.test(text)
    ? { ok: true, value: { [ruleIdBrand]: true, value: text } }
    : refused(
        `${text} is not a rule id: decide., check. or row. and lowercase words joined by hyphens, at most 64 characters.`,
      );
}

export function sessionId(text: string): Parsed<SessionId> {
  return sessionIdPattern.test(text)
    ? { ok: true, value: { [sessionIdBrand]: true, value: text } }
    : refused(
        "A session id is 1 to 128 letters, digits, dots, colons, underscores or hyphens.",
      );
}

export function skillName(text: string): Parsed<SkillName> {
  return text.length <= 64 && wordPattern.test(text)
    ? { ok: true, value: { [skillNameBrand]: true, value: text } }
    : refused(
        `${text} is not a skill name: lowercase words joined by hyphens, at most 64 characters.`,
      );
}

function namesRealInstant(text: string): boolean {
  const date = new Date(text);
  return !Number.isNaN(date.getTime()) && date.toISOString() === text;
}

export function instant(text: string): Parsed<Instant> {
  return instantPattern.test(text) && namesRealInstant(text)
    ? { ok: true, value: { [instantBrand]: true, value: text } }
    : refused(`${text} is not a UTC instant such as 2026-12-03T09:33:00.000Z.`);
}

export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function note(text: string): Parsed<Note> {
  const bytes = utf8Bytes(text);
  return bytes <= noteMaxBytes
    ? { ok: true, value: { [noteBrand]: true, value: text } }
    : refused(
        `The note is ${String(bytes)} UTF-8 bytes; the bound is ${String(noteMaxBytes)}.`,
      );
}

export function repositoryId(text: string): Parsed<RepositoryId> {
  return repositoryIdPattern.test(text)
    ? { ok: true, value: { [repositoryIdBrand]: true, value: text } }
    : refused(`${text} is not an owner/name repository id.`);
}

export function sha(text: string): Parsed<Sha> {
  return shaPattern.test(text)
    ? { ok: true, value: { [shaBrand]: true, value: text } }
    : refused(`${text} is not a 40-character lowercase hex SHA.`);
}

type GapFile =
  | { readonly kind: "missing-rule"; readonly nearest: string }
  | {
      readonly kind: "wrong-rule" | "unclear" | "not-reached";
      readonly rule: string;
    };

type RecordFileV2 = {
  readonly format: 2;
  readonly kind: "build";
  readonly time: string;
  readonly session:
    | { readonly kind: "known"; readonly id: string }
    | { readonly kind: "unknown" };
  readonly skill: string;
  readonly mode: string;
  readonly taskKind: string;
  readonly rulesUsed: readonly string[];
  readonly filesOpened: readonly string[];
  readonly outcome:
    | { readonly kind: "clean" }
    | { readonly kind: "gap"; readonly gap: GapFile };
  readonly pushback: string;
  readonly repository:
    | { readonly kind: "known"; readonly id: string }
    | { readonly kind: "unknown" };
  readonly commits: readonly string[] | "unknown";
  readonly note: string;
};

function gapFile(gap: Gap): GapFile {
  return gap.kind === "missing-rule"
    ? { kind: gap.kind, nearest: gap.nearest.value }
    : { kind: gap.kind, rule: gap.rule.value };
}

export function recordFile(record: UseRecord): RecordFileV2 {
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
}

export function formatUseRecord(record: UseRecord): string {
  return `${JSON.stringify(recordFile(record), null, 2)}\n`;
}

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

type BuildFields = Omit<UseRecord, "format" | "kind" | "commits">;

type ParsedBuildFields =
  | { readonly ok: true; readonly value: BuildFields }
  | { readonly ok: false; readonly field: string };

function parseTaskKind(source: object): string | null {
  const value = text(source, "taskKind");
  return value !== null && wordPattern.test(value) ? value : null;
}

function parseBuildFields(source: object): ParsedBuildFields {
  const time = brandedOrNull(source, "time", instant);
  if (time === null) return { ok: false, field: "time" };
  const session = knownOrUnknown(field(source, "session"), sessionId);
  if (session === null) return { ok: false, field: "session" };
  const skill = brandedOrNull(source, "skill", skillName);
  if (skill === null) return { ok: false, field: "skill" };
  const mode = oneOf(text(source, "mode"), modes);
  if (mode === null) return { ok: false, field: "mode" };
  const taskKind = parseTaskKind(source);
  if (taskKind === null) return { ok: false, field: "taskKind" };
  const rulesUsed = ruleList(field(source, "rulesUsed"));
  if (rulesUsed === null) return { ok: false, field: "rulesUsed" };
  const filesOpened = pathList(field(source, "filesOpened"));
  if (filesOpened === null) return { ok: false, field: "filesOpened" };
  const outcome = parseOutcome(field(source, "outcome"));
  if (outcome === null) return { ok: false, field: "outcome" };
  const pushback = oneOf(text(source, "pushback"), pushbacks);
  if (pushback === null) return { ok: false, field: "pushback" };
  const repository = knownOrUnknown(field(source, "repository"), repositoryId);
  if (repository === null) return { ok: false, field: "repository" };
  const noteText = brandedOrNull(source, "note", note);
  if (noteText === null) return { ok: false, field: "note" };
  return {
    ok: true,
    value: {
      time,
      session,
      skill,
      mode,
      taskKind,
      rulesUsed,
      filesOpened,
      outcome,
      pushback,
      repository,
      note: noteText,
    },
  };
}

function parseFormatOne(source: object): ParsedRecord<UseRecord> {
  const fields = parseBuildFields(source);
  return fields.ok
    ? {
        ok: true,
        value: {
          format: 2,
          kind: "build",
          ...fields.value,
          commits: "unknown",
        },
      }
    : unparseableField(fields.field);
}

function parseFormatTwo(source: object): ParsedRecord<UseRecord> {
  const kind = field(source, "kind");
  if (typeof kind !== "string") return unparseableField("kind");
  if (kind !== "build")
    return { ok: false, problem: "unknown-format", field: "kind" };
  const fields = parseBuildFields(source);
  if (!fields.ok) return unparseableField(fields.field);
  const commits = parseCommits(field(source, "commits"));
  if (commits === null) return unparseableField("commits");
  return {
    ok: true,
    value: { format: 2, kind: "build", ...fields.value, commits },
  };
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
