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

  const nonHtmlBlockInterrupts: readonly (readonly [string, string])[] = [
    ["fenced code block", "```ts\nconst x = 1;\n```"],
    ["thematic break", "---"],
    ["blockquote", "> blockquote"],
  ];

  test.each(nonHtmlBlockInterrupts)(
    "keeps a following %s outside the rule item",
    (_name, nextBlock) => {
      const markdown = [
        "- `decide.brand` **Brand** every unit.",
        nextBlock,
      ].join("\n");

      expect(ruleLinesIn(markdown)).toEqual([
        {
          id: "decide.brand",
          text: "- `decide.brand` **Brand** every unit.",
        },
      ]);
    },
  );

  test("keeps unindented prose after a closed indented fence outside the rule item", () => {
    const markdown = [
      "- `decide.plain-types` **Plain** types.",
      "",
      "  ```ts",
      "  type Id = string;",
      "  ```",
      "Unindented paragraph immediately after closed fence.",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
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

  const htmlBlockInterrupts: readonly (readonly [string, string])[] = [
    ["condition 1 script tag", "<script>alert(1)</script>"],
    ["condition 1 pre tag", "<pre>code</pre>"],
    ["condition 1 style tag", "<style>body{}</style>"],
    ["condition 1 textarea tag", "<textarea>text</textarea>"],
    ["condition 1 uppercase script tag", "<SCRIPT>alert(1)</SCRIPT>"],
    ["condition 2 HTML comment", "<!-- END:skills-blocks-report-step -->"],
    ["condition 3 processing instruction", '<?xml version="1.0"?>'],
    ["condition 4 uppercase declaration", "<!DOCTYPE html>"],
    ["condition 4 lowercase declaration", "<!element note>"],
    ["condition 5 CDATA section", "<![CDATA[raw text]]>"],
    ["condition 6 details tag", "<details>"],
    ["condition 6 div tag", "<div>"],
    ["condition 6 summary tag", "<summary>More</summary>"],
    ["condition 6 table tag", "<table>"],
    ["condition 6 closing div tag", "</div>"],
    ["condition 6 self-closing hr tag", "<hr/>"],
    ["condition 6 uppercase details tag", "<DETAILS>"],
  ];

  test.each(htmlBlockInterrupts)(
    "keeps CommonMark HTML block %s outside the rule item",
    (_name, htmlLine) => {
      const markdown = [
        "- `decide.brand` **Brand** every unit.",
        htmlLine,
      ].join("\n");

      expect(ruleLinesIn(markdown)).toEqual([
        {
          id: "decide.brand",
          text: "- `decide.brand` **Brand** every unit.",
        },
      ]);
    },
  );

  test("keeps CommonMark HTML block condition 7 tags as lazy continuation because condition 7 cannot interrupt a paragraph", () => {
    const markdown = [
      "- `decide.brand` **Brand** every unit.",
      "<span>inline</span>",
      '<a href="https://example.com">link</a>',
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "decide.brand",
        text: [
          "- `decide.brand` **Brand** every unit.",
          "<span>inline</span>",
          '<a href="https://example.com">link</a>',
        ].join("\n"),
      },
    ]);
  });

  test("keeps column-0 prose after an indented code block outside a bullet rule item", () => {
    const markdown = ["- `check.x` rule", "", "      code", "prose"].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "check.x",
        text: ["- `check.x` rule", "", "      code"].join("\n"),
      },
    ]);
  });

  test("keeps column-0 prose after an indented code block outside an ordered rule item", () => {
    const markdown = ["1. `check.x` rule", "", "       code", "prose"].join(
      "\n",
    );

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "check.x",
        text: ["1. `check.x` rule", "", "       code"].join("\n"),
      },
    ]);
  });

  test("keeps column-0 prose outside after a multi-line indented code block even when it contains fence markers", () => {
    const markdown = [
      "- `check.x` rule",
      "",
      "      ```ts",
      "      const value = 1;",
      "prose",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "check.x",
        text: [
          "- `check.x` rule",
          "",
          "      ```ts",
          "      const value = 1;",
        ].join("\n"),
      },
    ]);
  });

  test("expands tabs to 4-column stops when deciding indented code versus indented paragraph", () => {
    const codeMarkdown = ["- `check.x` rule", "", "\t  code", "prose"].join(
      "\n",
    );
    expect(ruleLinesIn(codeMarkdown)).toEqual([
      {
        id: "check.x",
        text: ["- `check.x` rule", "", "\t  code"].join("\n"),
      },
    ]);

    const paragraphMarkdown = ["- `check.x` rule", "", "\t text", "prose"].join(
      "\n",
    );
    expect(ruleLinesIn(paragraphMarkdown)).toEqual([
      {
        id: "check.x",
        text: ["- `check.x` rule", "", "\t text", "prose"].join("\n"),
      },
    ]);
  });

  test("allows lazy continuation after an indented paragraph three columns past item content following a blank line", () => {
    const bulletMarkdown = [
      "- `check.x` rule",
      "",
      "     paragraph",
      "prose",
    ].join("\n");
    expect(ruleLinesIn(bulletMarkdown)).toEqual([
      {
        id: "check.x",
        text: ["- `check.x` rule", "", "     paragraph", "prose"].join("\n"),
      },
    ]);

    const orderedMarkdown = [
      "1. `check.x` rule",
      "",
      "      paragraph",
      "prose",
    ].join("\n");
    expect(ruleLinesIn(orderedMarkdown)).toEqual([
      {
        id: "check.x",
        text: ["1. `check.x` rule", "", "      paragraph", "prose"].join("\n"),
      },
    ]);
  });

  test("keeps four-column-indented continuation without a blank line as paragraph so lazy continuation still attaches", () => {
    const markdown = [
      "- `check.x` rule",
      "      still paragraph",
      "prose",
    ].join("\n");

    expect(ruleLinesIn(markdown)).toEqual([
      {
        id: "check.x",
        text: ["- `check.x` rule", "      still paragraph", "prose"].join("\n"),
      },
    ]);
  });
});
