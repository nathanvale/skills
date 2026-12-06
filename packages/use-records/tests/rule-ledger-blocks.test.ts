import { describe, expect, test } from "bun:test";
import { ruleLinesIn } from "../src/rule-ledger.ts";

describe("ruleLinesIn block boundaries", () => {
  const listInterrupts: readonly (readonly [string, string])[] = [
    ["dash bullet", "- plain sibling bullet"],
    ["star bullet", "* star bullet"],
    ["plus bullet", "+ plus bullet"],
    ["dot ordered item", "2. plain ordered item"],
    ["paren ordered item", "2) plain ordered item"],
  ];

  test.each(listInterrupts)(
    "keeps a following %s outside the rule item",
    (_name, nextLine) => {
      const markdown = [
        "- `decide.brand` **Brand** every unit.",
        nextLine,
      ].join("\n");

      expect(ruleLinesIn(markdown)).toEqual([
        {
          id: "decide.brand",
          text: "- `decide.brand` **Brand** every unit.",
        },
      ]);
    },
  );

  test("ignores a 10-digit ordered prefix alone and after a blank line following a rule", () => {
    expect(ruleLinesIn("1234567890. `check.ten` Ten digits.")).toEqual([]);

    const afterBlank = [
      "- `decide.brand` **Brand** every unit.",
      "",
      "1234567890. `check.ten` Ten digits.",
    ].join("\n");

    expect(ruleLinesIn(afterBlank)).toEqual([
      {
        id: "decide.brand",
        text: "- `decide.brand` **Brand** every unit.",
      },
    ]);
  });

  test("treats a 10-digit line immediately after a rule as plain lazy prose rather than a rule", () => {
    const markdown = [
      "- `decide.brand` **Brand** every unit.",
      "1234567890. `check.ten` Ten digits.",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "decide.brand",
        text: [
          "- `decide.brand` **Brand** every unit.",
          "1234567890. `check.ten` Ten digits.",
        ].join("\n"),
      },
    ]);
  });

  test("keeps two consecutive 1 to 9 digit numbered rule lines as separate rules", () => {
    for (let digits = 1; digits <= 9; digits += 1) {
      const firstMarker = "1".repeat(digits);
      const secondMarker = "9".repeat(digits);
      const markdown = [
        `${firstMarker}. \`check.first\` First rule.`,
        `${secondMarker}. \`check.second\` Second rule.`,
      ].join("\n");

      expect(ruleLinesIn(markdown)).toEqual([
        {
          id: "check.first",
          text: `${firstMarker}. \`check.first\` First rule.`,
        },
        {
          id: "check.second",
          text: `${secondMarker}. \`check.second\` Second rule.`,
        },
      ]);
    }
  });
});
