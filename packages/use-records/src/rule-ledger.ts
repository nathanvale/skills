type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

type RuleLedger = {
  readonly active: readonly string[];
  readonly retired: readonly string[];
};

export type RuleIdProblem = {
  readonly kind: "duplicate" | "dangling" | "silently-removed" | "malformed";
  readonly id: string;
};

const ruleIdPattern = /^(?:decide|check|row)\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ruleIdMaxLength = 64;
const ruleLinePattern = /^(?:- |\| )`([^`\s]*\.[^`\s]*)`/;

const ruleIdShape =
  "A rule id is decide., check. or row. and lowercase words joined by hyphens, at most 64 characters.";

const ledgerShape =
  "The rule ledger must be an object with active and retired lists of rule ids.";

function wellFormedRuleId(text: string): boolean {
  return text.length <= ruleIdMaxLength && ruleIdPattern.test(text);
}

export function ruleIdsIn(markdown: string): readonly string[] {
  return markdown.split("\n").flatMap((line) => {
    const id = ruleLinePattern.exec(line)?.[1];
    return id === undefined ? [] : [id];
  });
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
