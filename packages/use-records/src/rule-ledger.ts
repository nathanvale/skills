import type { Parsed } from "./use-record.ts";
import { ruleId } from "./use-record.ts";

type RuleLedger = {
  readonly active: readonly string[];
  readonly retired: readonly string[];
};

export type RuleIdProblem = {
  readonly kind: "duplicate" | "dangling" | "silently-removed" | "malformed";
  readonly id: string;
};

type RuleLine = {
  readonly id: string;
  readonly text: string;
};

type BlockState =
  | { readonly kind: "paragraph" }
  | { readonly kind: "non-paragraph" }
  | { readonly kind: "indented-code" }
  | {
      readonly kind: "fence";
      readonly marker: "`" | "~";
      readonly length: number;
    };

const orderedMarkerDigitsSource = "\\d{1,9}";
const listItemPrefixPattern = new RegExp(
  `^(?:- |${orderedMarkerDigitsSource}\\. )`,
);
const ruleLinePattern = new RegExp(
  `^(?:- |${orderedMarkerDigitsSource}\\. |\\| )\`([^\`\\s]*\\.[^\`\\s]*)\``,
);
const indentedLinePattern = /^(?: +|\t)/;
const indentedCodeColumnOffset = 4;
const fenceOpenPattern = /^(`{3,}|~{3,})/;
const containerOrFenceStartPattern = new RegExp(
  `^(?:[-*+](?:[ \\t]|$)|${orderedMarkerDigitsSource}[.)](?:[ \\t]|$)|\`{3,}|~{3,}|>)`,
);
const nonParagraphLeafStartPattern =
  /^(?:#{1,6}(?:[ \t]|$)|\||(?:-[ \t]*){3,}$|(?:_[ \t]*){3,}$|(?:\*[ \t]*){3,}$|=+[ \t]*$)/;
const htmlBlockCondition6Tags = [
  "address",
  "article",
  "aside",
  "base",
  "basefont",
  "blockquote",
  "body",
  "caption",
  "center",
  "col",
  "colgroup",
  "dd",
  "details",
  "dialog",
  "dir",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "frame",
  "frameset",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "head",
  "header",
  "hr",
  "html",
  "iframe",
  "legend",
  "li",
  "link",
  "main",
  "menu",
  "menuitem",
  "nav",
  "noframes",
  "ol",
  "optgroup",
  "option",
  "p",
  "param",
  "search",
  "section",
  "summary",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "title",
  "tr",
  "track",
  "ul",
] as const;
const htmlBlockMarkupStartPattern = /^(?:<!--|<\?|<![A-Za-z]|<!\[CDATA\[)/;
const htmlBlockTagStartPattern = new RegExp(
  `^(?:<(?:pre|script|style|textarea)(?:[ \\t>]|$)|</?(?:${htmlBlockCondition6Tags.join("|")})(?:[ \\t]|$|/?>))`,
  "i",
);

const ruleIdShape =
  "A rule id is decide., check. or row. and lowercase words joined by hyphens, at most 64 characters.";

const ledgerShape =
  "The rule ledger must be an object with active and retired lists of rule ids.";

function wellFormedRuleId(text: string): boolean {
  return ruleId(text).ok;
}

function isNonParagraphLeafStart(line: string): boolean {
  return (
    nonParagraphLeafStartPattern.test(line) ||
    htmlBlockMarkupStartPattern.test(line) ||
    htmlBlockTagStartPattern.test(line)
  );
}

function startsNewBlock(line: string): boolean {
  return (
    containerOrFenceStartPattern.test(line) || isNonParagraphLeafStart(line)
  );
}

function isFenceClose(
  trimmed: string,
  state: Extract<BlockState, { readonly kind: "fence" }>,
): boolean {
  let count = 0;
  while (trimmed[count] === state.marker) count += 1;
  return count >= state.length && trimmed.slice(count).trim() === "";
}

function leadingColumns(line: string): number {
  let columns = 0;
  for (const char of line) {
    if (char === " ") {
      columns += 1;
    } else if (char === "\t") {
      columns += 4 - (columns % 4);
    } else {
      break;
    }
  }
  return columns;
}

function listItemContentIndent(line: string): number {
  return listItemPrefixPattern.exec(line)?.[0].length ?? 0;
}

function nextBlockState(options: {
  readonly state: BlockState;
  readonly line: string;
  readonly contentIndent: number;
}): BlockState {
  const { state, line, contentIndent } = options;
  const trimmed = line.trimStart();
  const isIndentedCode =
    leadingColumns(line) >= contentIndent + indentedCodeColumnOffset;
  switch (state.kind) {
    case "fence":
      return isFenceClose(trimmed, state) ? { kind: "non-paragraph" } : state;
    case "indented-code":
    case "non-paragraph":
      if (isIndentedCode) return { kind: "indented-code" };
      break;
    case "paragraph":
      if (isIndentedCode) return { kind: "paragraph" };
      break;
    default: {
      const unhandled: never = state;
      return unhandled;
    }
  }
  const fence = fenceOpenPattern.exec(trimmed)?.[1];
  if (fence !== undefined) {
    return {
      kind: "fence",
      marker: fence[0] === "~" ? "~" : "`",
      length: fence.length,
    };
  }
  return isNonParagraphLeafStart(trimmed)
    ? { kind: "non-paragraph" }
    : { kind: "paragraph" };
}

function nextNonBlankIndex(lines: readonly string[], start: number): number {
  let cursor = start;
  while (cursor < lines.length && (lines[cursor] ?? "").trim() === "")
    cursor += 1;
  return cursor;
}

function continuationTarget(options: {
  readonly lines: readonly string[];
  readonly cursor: number;
  readonly state: BlockState;
  readonly contentIndent: number;
}): { readonly end: number; readonly state: BlockState } | null {
  const { lines, cursor, state, contentIndent } = options;
  const line = lines[cursor] ?? "";
  if (indentedLinePattern.test(line)) {
    return {
      end: cursor,
      state: nextBlockState({ state, line, contentIndent }),
    };
  }
  if (line.trim() !== "") {
    if (state.kind !== "paragraph" || startsNewBlock(line)) return null;
    return { end: cursor, state: { kind: "paragraph" } };
  }
  const nextContent = nextNonBlankIndex(lines, cursor + 1);
  const nextLine = lines[nextContent];
  if (nextLine === undefined || !indentedLinePattern.test(nextLine)) {
    return null;
  }
  const priorState: BlockState =
    state.kind === "fence" ? state : { kind: "non-paragraph" };
  return {
    end: nextContent,
    state: nextBlockState({
      state: priorState,
      line: nextLine,
      contentIndent,
    }),
  };
}

function readBulletBlock(
  lines: readonly string[],
  start: number,
): { readonly text: string; readonly end: number } {
  const first = lines[start] ?? "";
  if (first.startsWith("| ")) return { text: first, end: start };
  const contentIndent = listItemContentIndent(first);
  let end = start;
  let state: BlockState = { kind: "paragraph" };
  while (end + 1 < lines.length) {
    const next = continuationTarget({
      lines,
      cursor: end + 1,
      state,
      contentIndent,
    });
    if (next === null) break;
    end = next.end;
    state = next.state;
  }
  return { text: lines.slice(start, end + 1).join("\n"), end };
}

export function ruleLinesIn(markdown: string): readonly RuleLine[] {
  const lines = markdown.split(/\r?\n/);
  const result: RuleLine[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const id = ruleLinePattern.exec(lines[index] ?? "")?.[1];
    if (id === undefined) continue;
    const block = readBulletBlock(lines, index);
    result.push({ id, text: block.text });
    index = block.end;
  }
  return result;
}

export function ruleIdsIn(markdown: string): readonly string[] {
  return ruleLinesIn(markdown).map((entry) => entry.id);
}

function idList(value: unknown): readonly unknown[] | null {
  return Array.isArray(value) ? value : null;
}

export function parseRuleLedger(raw: unknown): Parsed<RuleLedger> {
  if (typeof raw !== "object" || raw === null)
    return { ok: false, reason: ledgerShape };
  const active = idList(Reflect.get(raw, "active"));
  const retired = idList(Reflect.get(raw, "retired"));
  if (active === null || retired === null)
    return { ok: false, reason: ledgerShape };
  const ids: string[] = [];
  for (const id of [...active, ...retired]) {
    if (typeof id !== "string" || !wellFormedRuleId(id))
      return {
        ok: false,
        reason: `The rule ledger holds a malformed rule id: ${String(id)}. ${ruleIdShape}`,
      };
    ids.push(id);
  }
  return {
    ok: true,
    value: {
      active: ids.slice(0, active.length),
      retired: ids.slice(active.length),
    },
  };
}

function repeated(ids: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) twice.add(id);
    seen.add(id);
  }
  return [...twice];
}

export function ruleLedgerProblems(
  found: readonly string[],
  ledger: RuleLedger,
): readonly RuleIdProblem[] {
  const active = new Set(ledger.active);
  const lines = new Set(found);
  const duplicates = new Set([
    ...repeated(found),
    ...repeated([...ledger.active, ...ledger.retired]),
  ]);
  return [
    ...[...duplicates].map((id) => ({ kind: "duplicate", id }) as const),
    ...[...lines]
      .filter((id) => !wellFormedRuleId(id))
      .map((id) => ({ kind: "malformed", id }) as const),
    ...[...lines]
      .filter((id) => wellFormedRuleId(id) && !active.has(id))
      .map((id) => ({ kind: "dangling", id }) as const),
    ...ledger.active
      .filter((id) => !lines.has(id))
      .map((id) => ({ kind: "silently-removed", id }) as const),
  ];
}

const problemWords: Readonly<Record<RuleIdProblem["kind"], string>> = {
  duplicate:
    "appears more than once; give each rule line its own id, and list each id once in the ledger",
  dangling:
    "is on a rule line but is not an active id in the ledger; add it to active, or use a new id (a retired id never comes back)",
  "silently-removed":
    "is active in the ledger but no rule line carries it; put it back on its line, or move it from active to retired",
  malformed: `is not a well-formed rule id; ${ruleIdShape}`,
};

export function ruleLedgerReport(
  problems: readonly RuleIdProblem[],
  ledgerPath: string,
): string {
  return problems
    .map(
      (problem) =>
        `${problem.kind} ${problem.id}: ${problemWords[problem.kind]}. Repair: edit the skill's rule lines or ${ledgerPath}, then run its tests again.`,
    )
    .join("\n");
}
