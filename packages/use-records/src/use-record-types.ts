const ruleIdBrand: unique symbol = Symbol("ruleId");
const sessionIdBrand: unique symbol = Symbol("sessionId");
const skillNameBrand: unique symbol = Symbol("skillName");
const instantBrand: unique symbol = Symbol("instant");
const noteBrand: unique symbol = Symbol("note");
const repositoryIdBrand: unique symbol = Symbol("repositoryId");
const shaBrand: unique symbol = Symbol("sha");
const sourceFileBrand: unique symbol = Symbol("sourceFile");
const lineNumberBrand: unique symbol = Symbol("lineNumber");
const findingUrlBrand: unique symbol = Symbol("findingUrl");

export type RuleId = { readonly [ruleIdBrand]: true; readonly value: string };
type SessionId = {
  readonly [sessionIdBrand]: true;
  readonly value: string;
};
export type SkillName = {
  readonly [skillNameBrand]: true;
  readonly value: string;
};
export type Instant = { readonly [instantBrand]: true; readonly value: string };
export type Note = { readonly [noteBrand]: true; readonly value: string };
type RepositoryId = {
  readonly [repositoryIdBrand]: true;
  readonly value: string;
};
export type Sha = { readonly [shaBrand]: true; readonly value: string };
export type SourceFile = {
  readonly [sourceFileBrand]: true;
  readonly value: string;
};
export type LineNumber = {
  readonly [lineNumberBrand]: true;
  readonly value: number;
};
type FindingUrl = {
  readonly [findingUrlBrand]: true;
  readonly value: string;
};

export type Commits = readonly Sha[] | "unknown";
export type StampedCommit = Sha | "unknown";

export type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

export const recordKinds = ["build", "review", "finding"] as const;
export const findingSources = ["review", "fix"] as const;
export type FindingSource = (typeof findingSources)[number];
export const findingPriorities = ["P0", "P1"] as const;
export type FindingPriority = (typeof findingPriorities)[number];
export const allPriorities = ["P0", "P1", "P2", "P3"] as const;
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

export type Envelope = {
  readonly format: 2;
  readonly time: Instant;
  readonly session: SessionRef;
  readonly repository: RepositoryRef;
  readonly skill: SkillName;
  readonly note: Note;
};

export type BuildRecord = Envelope & {
  readonly kind: "build";
  readonly mode: Mode;
  readonly taskKind: string;
  readonly rulesUsed: readonly RuleId[];
  readonly filesOpened: readonly string[];
  readonly outcome: Outcome;
  readonly pushback: Pushback;
  readonly commits: Commits;
};

export type ReviewRecord = Envelope & {
  readonly kind: "review";
  readonly reviewed: StampedCommit;
  readonly cleanRules: readonly RuleId[];
};

export type ReviewFindingRecord = Envelope & {
  readonly kind: "finding";
  readonly source: "review";
  readonly priority: FindingPriority;
  readonly rule: RuleId;
  readonly gap: GapKind;
  readonly why: Note;
  readonly file: SourceFile;
  readonly line: LineNumber;
  readonly introducedBy: StampedCommit;
};

export type FixFindingRecord = Envelope & {
  readonly kind: "finding";
  readonly source: "fix";
  readonly priority: FindingPriority;
  readonly rule: RuleId | "none";
  readonly gap: GapKind;
  readonly why: Note;
  readonly file: SourceFile | "unknown";
  readonly line: LineNumber | "unknown";
  readonly introducedBy: StampedCommit;
  readonly fixedIn: StampedCommit;
  readonly finding: FindingUrl;
  readonly expected: Note;
  readonly actual: Note;
};

export type FindingRecord = ReviewFindingRecord | FixFindingRecord;
export type UseRecord = BuildRecord | ReviewRecord | FindingRecord;

export const noteMaxBytes = 500;
export const recordMaxBytes = 16_384;
export const maxLineNumber = 10_000_000;

const ruleIdPattern = /^(?:decide|check|row)\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const wordPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sessionIdPattern = /^[A-Za-z0-9._:-]{1,128}$/;
const repositoryIdPattern = /^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/;
export const skillPathPattern =
  /^[A-Za-z0-9-]+(?:\/[A-Za-z0-9-]+)*\.(?:md|html)$/;
const instantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const shaPattern = /^[0-9a-f]{40}$/;

function refused<T>(reason: string): Parsed<T> {
  return { ok: false, reason };
}

export function hasControlChar(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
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

export function nonEmptyNote(text: string): Parsed<Note> {
  if (text.trim().length === 0) return refused("Value must not be empty.");
  return note(text);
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

export function sourceFile(text: string): Parsed<SourceFile> {
  if (
    text.length === 0 ||
    text.length > 1024 ||
    text === "unknown" ||
    hasControlChar(text) ||
    text.includes("\\")
  )
    return refused(`${text} is not a relative repository file path.`);
  const segments = text.split("/");
  if (
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  )
    return refused(`${text} is not a relative repository file path.`);
  return { ok: true, value: { [sourceFileBrand]: true, value: text } };
}

export function lineNumber(value: number): Parsed<LineNumber> {
  return Number.isInteger(value) && value >= 1 && value <= maxLineNumber
    ? { ok: true, value: { [lineNumberBrand]: true, value } }
    : refused(
        `Line must be an integer between 1 and ${String(maxLineNumber)}.`,
      );
}

export function findingUrl(text: string): Parsed<FindingUrl> {
  if (
    text.length === 0 ||
    text.length > 2048 ||
    hasControlChar(text) ||
    /\s/.test(text)
  )
    return refused(`${text} is not an http or https URL.`);
  try {
    const parsed = new URL(text);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      parsed.hostname.length === 0
    )
      return refused(`${text} is not an http or https URL.`);
    return { ok: true, value: { [findingUrlBrand]: true, value: text } };
  } catch {
    return refused(`${text} is not an http or https URL.`);
  }
}
