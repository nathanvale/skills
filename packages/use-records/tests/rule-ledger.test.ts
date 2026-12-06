import { describe, expect, test } from "bun:test";
import type { RuleIdProblem } from "../src/rule-ledger.ts";
import {
  parseRuleLedger,
  ruleIdsIn,
  ruleLedgerProblems,
  ruleLinesIn,
} from "../src/rule-ledger.ts";

const skillText = [
  "## Decide",
  "",
  "- `decide.inject-clock` **Inject a clock.** Text.",
  "- **Situations:** not a rule line, `decide.not-this` is prose.",
  "",
  "| Id | You see | Reach for |",
  "| --- | --- | --- |",
  "| `row.child-process-cost` | Many children | Measure first |",
  "| plain cell | no id | here |",
  "- `check.masked-guard` **Masked guard:** text.",
  "- `tsc --noEmit` passes, a code span with a space, so no rule id.",
  "- `Bun.version` is read, so this line looks like an id.",
].join("\n");

describe("ruleIdsIn", () => {
  test("reads the id at the start of each bullet and table row, in order, and nothing else", () => {
    expect(ruleIdsIn(skillText)).toEqual([
      "decide.inject-clock",
      "row.child-process-cost",
      "check.masked-guard",
      "Bun.version",
    ]);
  });

  test("reads a malformed id as written, so the ledger check can name it", () => {
    expect(ruleIdsIn("- `Decide.Clock` text\n| `row.` | x |")).toEqual([
      "Decide.Clock",
      "row.",
    ]);
  });

  test("reads ids from numbered list items as well as bullets and table rows across generated inputs", () => {
    const families = ["decide", "check", "row"] as const;
    for (let sample = 1; sample <= 25; sample += 1) {
      const family = families[sample % families.length] ?? "check";
      const id = `${family}.rule-item-${String(sample)}`;
      const bullet = `- \`${id}\` Bullet text.`;
      const numbered = `${String(sample)}. \`${id}\` Numbered text.`;
      const row = `| \`${id}\` | Cell | Value |`;
      const prose = `${String(sample)}. Plain numbered prose with \`${id}\` inline.`;
      expect(ruleIdsIn([bullet, numbered, row, prose].join("\n"))).toEqual([
        id,
        id,
        id,
      ]);
    }
  });
});

describe("ruleLinesIn", () => {
  test("captures whole-bullet text including indented continuation lines and fenced code blocks", () => {
    const markdown = [
      "## Decide",
      "",
      "- `decide.brand` **Brand** every unit.",
      "",
      "  ```ts",
      '  type Milliseconds = number & { readonly __brand: "Milliseconds" };',
      "",
      "  function isMilliseconds(v: number): v is Milliseconds {",
      "    return Number.isInteger(v) && v >= 0;",
      "  }",
      "  ```",
      "",
      "- `decide.parse` **Parse** at the trust boundary.",
      "",
      "## Done",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "decide.brand",
        text: [
          "- `decide.brand` **Brand** every unit.",
          "",
          "  ```ts",
          '  type Milliseconds = number & { readonly __brand: "Milliseconds" };',
          "",
          "  function isMilliseconds(v: number): v is Milliseconds {",
          "    return Number.isInteger(v) && v >= 0;",
          "  }",
          "  ```",
        ].join("\n"),
      },
      {
        id: "decide.parse",
        text: "- `decide.parse` **Parse** at the trust boundary.",
      },
    ]);
  });

  test("captures numbered items with indented code blocks and single-line table rows without trailing blank lines", () => {
    const markdown = [
      "1. `check.accept-dependencies` **Accept dependencies.**",
      "",
      "   ```ts",
      "   function processOrder(order: unknown, gateway: unknown) {}",
      "   ```",
      "",
      "2. `check.return-results` **Return results.**",
      "",
      "| Id | You see | Reach for |",
      "| --- | --- | --- |",
      "| `row.spawn-env-snapshot` | Spawn without env | Pass explicit env |",
      "  indented line after table does not attach to row",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "check.accept-dependencies",
        text: [
          "1. `check.accept-dependencies` **Accept dependencies.**",
          "",
          "   ```ts",
          "   function processOrder(order: unknown, gateway: unknown) {}",
          "   ```",
        ].join("\n"),
      },
      {
        id: "check.return-results",
        text: "2. `check.return-results` **Return results.**",
      },
      {
        id: "row.spawn-env-snapshot",
        text: "| `row.spawn-env-snapshot` | Spawn without env | Pass explicit env |",
      },
    ]);
  });

  test("preserves rule text and detects indented-line edits across generated multi-line bullets", () => {
    const families = ["decide", "check", "row"] as const;
    for (let sample = 1; sample <= 20; sample += 1) {
      const family = families[sample % families.length] ?? "decide";
      const firstId = `${family}.alpha-${String(sample)}`;
      const secondId = `${family}.beta-${String(sample)}`;
      const before = [
        `- \`${firstId}\` First rule ${String(sample)}.`,
        `  continuation ${String(sample)}`,
        `- \`${secondId}\` Second rule ${String(sample)}.`,
      ].join("\n");
      const after = [
        `- \`${firstId}\` First rule ${String(sample)}.`,
        `  continuation ${String(sample)} updated`,
        `- \`${secondId}\` Second rule ${String(sample)}.`,
      ].join("\n");

      const beforeEntries = ruleLinesIn(before);
      const afterEntries = ruleLinesIn(after);
      expect(beforeEntries.map((entry) => entry.id)).toEqual([
        firstId,
        secondId,
      ]);
      expect(beforeEntries[0]?.text).not.toBe(afterEntries[0]?.text);
      expect(beforeEntries[1]?.text).toBe(afterEntries[1]?.text);
    }
  });

  test("keeps unindented lazy continuation lines inside bullet and numbered rule items", () => {
    const markdown = [
      "- `decide.brand` **Brand** every unit.",
      "continued without indent on line two",
      "and line three.",
      "1. `check.return-results` **Return results.**",
      "lazy continuation of a numbered item.",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "decide.brand",
        text: [
          "- `decide.brand` **Brand** every unit.",
          "continued without indent on line two",
          "and line three.",
        ].join("\n"),
      },
      {
        id: "check.return-results",
        text: [
          "1. `check.return-results` **Return results.**",
          "lazy continuation of a numbered item.",
        ].join("\n"),
      },
    ]);
  });

  test("detects edits made only to unindented lazy continuation lines across generated rule items", () => {
    const families = ["decide", "check", "row"] as const;
    for (let sample = 1; sample <= 20; sample += 1) {
      const family = families[sample % families.length] ?? "decide";
      const firstId = `${family}.lazy-alpha-${String(sample)}`;
      const secondId = `${family}.lazy-beta-${String(sample)}`;
      const before = [
        `- \`${firstId}\` First rule ${String(sample)}.`,
        `lazy continuation ${String(sample)}`,
        `- \`${secondId}\` Second rule ${String(sample)}.`,
      ].join("\n");
      const after = [
        `- \`${firstId}\` First rule ${String(sample)}.`,
        `lazy continuation ${String(sample)} updated`,
        `- \`${secondId}\` Second rule ${String(sample)}.`,
      ].join("\n");

      const beforeEntries = ruleLinesIn(before);
      const afterEntries = ruleLinesIn(after);
      expect(beforeEntries.map((entry) => entry.id)).toEqual([
        firstId,
        secondId,
      ]);
      expect(beforeEntries[0]?.text).not.toBe(afterEntries[0]?.text);
      expect(beforeEntries[1]?.text).toBe(afterEntries[1]?.text);
    }
  });

  test("keeps a following bullet or ordered list item outside the rule item", () => {
    const markdown = [
      "- `decide.brand` **Brand** every unit.",
      "- plain sibling bullet",
      "- `decide.parse` **Parse** at the trust boundary.",
      "* star bullet",
      "- `decide.tag` **Tag** every state.",
      "+ plus bullet",
      "1. `check.return-results` **Return results.**",
      "2. plain ordered item",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "decide.brand",
        text: "- `decide.brand` **Brand** every unit.",
      },
      {
        id: "decide.parse",
        text: "- `decide.parse` **Parse** at the trust boundary.",
      },
      {
        id: "decide.tag",
        text: "- `decide.tag` **Tag** every state.",
      },
      {
        id: "check.return-results",
        text: "1. `check.return-results` **Return results.**",
      },
    ]);
  });

  test("keeps a following heading outside the rule item", () => {
    const markdown = ["- `decide.brand` **Brand** every unit.", "## Done"].join(
      "\n",
    );

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "decide.brand",
        text: "- `decide.brand` **Brand** every unit.",
      },
    ]);
  });

  test("keeps a following table row outside the rule item and never continues a table row", () => {
    const markdown = [
      "- `decide.brand` **Brand** every unit.",
      "| Id | You see | Reach for |",
      "| --- | --- | --- |",
      "| `row.spawn-env-snapshot` | Spawn without env | Pass explicit env |",
      "unindented line after table row does not attach",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "decide.brand",
        text: "- `decide.brand` **Brand** every unit.",
      },
      {
        id: "row.spawn-env-snapshot",
        text: "| `row.spawn-env-snapshot` | Spawn without env | Pass explicit env |",
      },
    ]);
  });

  test("stops lazy continuation after a blank line", () => {
    const markdown = [
      "- `decide.brand` **Brand** every unit.",
      "",
      "Unindented paragraph after a blank line.",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "decide.brand",
        text: "- `decide.brand` **Brand** every unit.",
      },
    ]);
  });

  test("keeps fences, thematic breaks, blockquotes, HTML comments, and post-fence prose outside the rule item", () => {
    const markdown = [
      "- `decide.brand` **Brand** every unit.",
      "```ts",
      "const x = 1;",
      "```",
      "- `decide.parse` **Parse** at the trust boundary.",
      "---",
      "- `decide.tag` **Tag** every state.",
      "> blockquote",
      "- `decide.inject` **Inject** volatile dependencies.",
      "<!-- END:skills-blocks-report-step -->",
      "- `decide.plain-types` **Plain** types.",
      "",
      "  ```ts",
      "  type Id = string;",
      "  ```",
      "Unindented paragraph immediately after closed fence.",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "decide.brand",
        text: "- `decide.brand` **Brand** every unit.",
      },
      {
        id: "decide.parse",
        text: "- `decide.parse` **Parse** at the trust boundary.",
      },
      {
        id: "decide.tag",
        text: "- `decide.tag` **Tag** every state.",
      },
      {
        id: "decide.inject",
        text: "- `decide.inject` **Inject** volatile dependencies.",
      },
      {
        id: "decide.plain-types",
        text: [
          "- `decide.plain-types` **Plain** types.",
          "",
          "  ```ts",
          "  type Id = string;",
          "  ```",
        ].join("\n"),
      },
    ]);
  });
});

describe("parseRuleLedger", () => {
  test("parses active and retired ids", () => {
    expect(
      parseRuleLedger({ active: ["decide.tag"], retired: ["row.old"] }),
    ).toEqual({
      ok: true,
      value: { active: ["decide.tag"], retired: ["row.old"] },
    });
  });

  const refusals: readonly (readonly [string, unknown, string])[] = [
    [
      "not an object",
      [],
      "The rule ledger must be an object with active and retired lists of rule ids.",
    ],
    [
      "active missing",
      { retired: [] },
      "The rule ledger must be an object with active and retired lists of rule ids.",
    ],
    [
      "retired not a list",
      { active: [], retired: "row.old" },
      "The rule ledger must be an object with active and retired lists of rule ids.",
    ],
    [
      "a malformed id",
      { active: ["decide.Tag"], retired: [] },
      "The rule ledger holds a malformed rule id: decide.Tag. A rule id is decide., check. or row. and lowercase words joined by hyphens, at most 64 characters.",
    ],
    [
      "an id that is not a string",
      { active: [7], retired: [] },
      "The rule ledger holds a malformed rule id: 7. A rule id is decide., check. or row. and lowercase words joined by hyphens, at most 64 characters.",
    ],
  ];

  test.each(refusals)("refuses %s", (_name, raw, reason) => {
    expect(parseRuleLedger(raw)).toEqual({ ok: false, reason });
  });

  test("accepts a 64-character id and refuses a 65-character one", () => {
    const longest = `row.${"a".repeat(60)}`;
    expect(longest.length).toBe(64);
    expect(parseRuleLedger({ active: [longest], retired: [] })).toEqual({
      ok: true,
      value: { active: [longest], retired: [] },
    });
    expect(parseRuleLedger({ active: [`${longest}a`], retired: [] })).toEqual({
      ok: false,
      reason: `The rule ledger holds a malformed rule id: ${longest}a. A rule id is decide., check. or row. and lowercase words joined by hyphens, at most 64 characters.`,
    });
  });
});

describe("ruleLedgerProblems", () => {
  const ledger = {
    active: ["decide.tag", "check.masked-guard"],
    retired: ["row.old"],
  };

  const cases: readonly (readonly [
    string,
    readonly string[],
    { readonly active: readonly string[]; readonly retired: readonly string[] },
    readonly RuleIdProblem[],
  ])[] = [
    [
      "every active id on one line",
      ["decide.tag", "check.masked-guard"],
      ledger,
      [],
    ],
    [
      "an id on two lines",
      ["decide.tag", "check.masked-guard", "decide.tag"],
      ledger,
      [{ kind: "duplicate", id: "decide.tag" }],
    ],
    [
      "an id the ledger does not hold",
      ["decide.tag", "check.masked-guard", "row.new"],
      ledger,
      [{ kind: "dangling", id: "row.new" }],
    ],
    [
      "a retired id back on a line",
      ["decide.tag", "check.masked-guard", "row.old"],
      ledger,
      [{ kind: "dangling", id: "row.old" }],
    ],
    [
      "an active id no line carries",
      ["decide.tag"],
      ledger,
      [{ kind: "silently-removed", id: "check.masked-guard" }],
    ],
    [
      "a malformed id on a line",
      ["decide.tag", "check.masked-guard", "Decide.Tag"],
      ledger,
      [{ kind: "malformed", id: "Decide.Tag" }],
    ],
    [
      "an id both active and retired",
      ["decide.tag", "check.masked-guard"],
      { active: ["decide.tag", "check.masked-guard"], retired: ["decide.tag"] },
      [{ kind: "duplicate", id: "decide.tag" }],
    ],
    [
      "an id listed twice as active",
      ["decide.tag", "check.masked-guard"],
      {
        active: ["decide.tag", "check.masked-guard", "decide.tag"],
        retired: [],
      },
      [{ kind: "duplicate", id: "decide.tag" }],
    ],
    [
      "an id moved to retired with its line removed",
      ["decide.tag"],
      { active: ["decide.tag"], retired: ["check.masked-guard", "row.old"] },
      [],
    ],
  ];

  test.each(cases)("%s", (_name, found, held, problems) => {
    expect(ruleLedgerProblems(found, held)).toEqual(problems);
  });
});
