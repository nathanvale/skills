import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  parseRuleLedger,
  ruleIdsIn,
  ruleLedgerProblems,
  ruleLedgerReport,
} from "../../src/index.ts";

export type RuleCounts = {
  readonly decide: number;
  readonly check: number;
  readonly row: number;
};

const ruleFiles = ["SKILL.md", "review-checklist.md", "situations.md"];

function idsByFamily(ids: readonly string[]): RuleCounts {
  const count = (family: string): number =>
    ids.filter((id) => id.startsWith(`${family}.`)).length;
  return { decide: count("decide"), check: count("check"), row: count("row") };
}

export function testSkillPackage(folder: string, counts: RuleCounts): void {
  const skill = basename(folder);

  test(`${skill}: every rule line carries one active id from rule-ledger.json`, () => {
    const found = ruleFiles.flatMap((file) =>
      ruleIdsIn(readFileSync(join(folder, file), "utf8")),
    );
    const ledger = parseRuleLedger(
      JSON.parse(readFileSync(join(folder, "rule-ledger.json"), "utf8")),
    );
    if (!ledger.ok) throw new Error(ledger.reason);
    expect(
      ruleLedgerReport(
        ruleLedgerProblems(found, ledger.value),
        `${folder}/rule-ledger.json`,
      ),
    ).toBe("");
    expect(idsByFamily(found)).toEqual(counts);
  });
}
