import { describe, expect, test } from "bun:test";
import { parseFixDiff } from "../src/git-blame.ts";
import { lineNumber, sourceFile } from "../src/use-record.ts";

function must<T>(
  parsed: { ok: true; value: T } | { ok: false; reason: string },
): T {
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

describe("parseFixDiff", () => {
  test("unquotes git-quoted paths and reports unrepresentable quoted paths as unknown rather than a later file", () => {
    const quotedDoubleQuote = [
      'diff --git "a/src/a\\"b.ts" "b/src/a\\"b.ts"',
      "index 1111111..2222222 100644",
      '--- "a/src/a\\"b.ts"',
      '+++ "b/src/a\\"b.ts"',
      "@@ -2 +2 @@",
      "-old",
      "+new",
    ].join("\n");
    expect(parseFixDiff(quotedDoubleQuote)).toEqual({
      file: must(sourceFile('src/a"b.ts')),
      line: must(lineNumber(2)),
      targets: [{ file: 'src/a"b.ts', ranges: [[2, 2]] }],
    });

    const quotedControlAndOther = [
      'diff --git "a/src/a\\tb.ts" "b/src/a\\tb.ts"',
      "index 1111111..2222222 100644",
      '--- "a/src/a\\tb.ts"',
      '+++ "b/src/a\\tb.ts"',
      "@@ -1 +1 @@",
      "-old",
      "+new",
      "diff --git a/y.ts b/y.ts",
      "index 1111111..2222222 100644",
      "--- a/y.ts",
      "+++ b/y.ts",
      "@@ -3 +3 @@",
      "-y1",
      "+y2",
    ].join("\n");
    expect(parseFixDiff(quotedControlAndOther)).toEqual({
      file: "unknown",
      line: "unknown",
      targets: [
        { file: "src/a\tb.ts", ranges: [[1, 1]] },
        { file: "y.ts", ranges: [[3, 3]] },
      ],
    });
  });

  test("builds blame ranges only from removed lines when a hunk includes unchanged context lines", () => {
    const joinedHunkDiff = [
      "diff --git a/src/app.ts b/src/app.ts",
      "index 1111111..2222222 100644",
      "--- a/src/app.ts",
      "+++ b/src/app.ts",
      "@@ -1,5 +1,5 @@",
      "-line 1 old",
      "+line 1 new",
      " line 2 unchanged",
      " line 3 unchanged",
      " line 4 unchanged",
      "-line 5 old",
      "+line 5 new",
    ].join("\n");
    expect(parseFixDiff(joinedHunkDiff)).toEqual({
      file: must(sourceFile("src/app.ts")),
      line: must(lineNumber(1)),
      targets: [
        {
          file: "src/app.ts",
          ranges: [
            [1, 1],
            [5, 5],
          ],
        },
      ],
    });
  });
});
