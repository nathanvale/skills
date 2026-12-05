import { expect, test } from "bun:test";
import type {
  FixFindingRecord,
  ReviewFindingRecord,
  ReviewRecord,
  UseRecord,
} from "../src/use-record.ts";
import {
  findingUrl,
  formatUseRecord,
  instant,
  lineNumber,
  note,
  parseFormatTwoUseRecord,
  parseUseRecord,
  repositoryId,
  ruleId,
  sessionId,
  sha,
  skillName,
  sourceFile,
} from "../src/use-record.ts";

function must<T>(
  parsed: { ok: true; value: T } | { ok: false; reason: string },
): T {
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

const sampleSha = "a".repeat(40);
const secondSha = "b".repeat(40);

const reviewRecord: ReviewRecord = {
  format: 2,
  kind: "review",
  time: must(instant("2026-12-05T09:00:00.000Z")),
  session: { kind: "known", id: must(sessionId("review-1")) },
  repository: { kind: "known", id: must(repositoryId("example/widgets")) },
  skill: must(skillName("test-design")),
  note: must(note("Clean pass on the rest.")),
  reviewed: must(sha(sampleSha)),
  cleanRules: [must(ruleId("decide.own-data")), must(ruleId("row.races"))],
};

const reviewFindingRecord: ReviewFindingRecord = {
  format: 2,
  kind: "finding",
  source: "review",
  time: must(instant("2026-12-05T09:01:00.000Z")),
  session: { kind: "known", id: must(sessionId("review-1")) },
  repository: { kind: "known", id: must(repositoryId("example/widgets")) },
  skill: must(skillName("test-design")),
  note: must(note("")),
  priority: "P0",
  rule: must(ruleId("decide.own-data")),
  gap: "not-reached",
  why: must(note("Shared mutable state across tests.")),
  file: must(sourceFile("src/store.ts")),
  line: must(lineNumber(42)),
  introducedBy: must(sha(sampleSha)),
};

const fixFindingRecord: FixFindingRecord = {
  format: 2,
  kind: "finding",
  source: "fix",
  time: must(instant("2026-12-05T09:02:00.000Z")),
  session: { kind: "known", id: must(sessionId("fix-1")) },
  repository: { kind: "known", id: must(repositoryId("example/widgets")) },
  skill: must(skillName("test-design")),
  note: must(note("")),
  priority: "P1",
  rule: must(ruleId("decide.own-data")),
  gap: "unclear",
  why: must(note("Rule did not warn about module-level caches.")),
  file: must(sourceFile("src/store.ts")),
  line: must(lineNumber(42)),
  introducedBy: must(sha(sampleSha)),
  fixedIn: must(sha(secondSha)),
  finding: must(findingUrl("https://github.com/example/widgets/pull/1#r1")),
  expected: must(note("Each test owns its store.")),
  actual: must(note("Tests shared one store.")),
};

const noneFixFindingRecord: FixFindingRecord = {
  ...fixFindingRecord,
  skill: must(skillName("none")),
  rule: "none",
  file: "unknown",
  line: "unknown",
  introducedBy: "unknown",
  fixedIn: "unknown",
};

test("format 2 review and finding records round-trip cleanly", () => {
  const cases: readonly UseRecord[] = [
    reviewRecord,
    { ...reviewRecord, reviewed: "unknown", cleanRules: [] },
    reviewFindingRecord,
    { ...reviewFindingRecord, introducedBy: "unknown" },
    fixFindingRecord,
    noneFixFindingRecord,
  ];
  for (const record of cases) {
    expect(parseUseRecord(formatUseRecord(record))).toEqual({
      ok: true,
      value: record,
    });
    expect(parseFormatTwoUseRecord(formatUseRecord(record))).toEqual({
      ok: true,
      value: record,
    });
  }
});

test.each([
  [
    "format 2 review with skill none",
    formatUseRecord(reviewRecord).replace(
      '"skill": "test-design"',
      '"skill": "none"',
    ),
    { problem: "unparseable", field: "skill" },
  ],
  [
    "format 2 review finding with skill none",
    formatUseRecord(reviewFindingRecord).replace(
      '"skill": "test-design"',
      '"skill": "none"',
    ),
    { problem: "unparseable", field: "skill" },
  ],
  [
    "format 2 review finding with rule none",
    formatUseRecord(reviewFindingRecord).replace(
      '"rule": "decide.own-data"',
      '"rule": "none"',
    ),
    { problem: "unparseable", field: "rule" },
  ],
  [
    "format 2 fix finding with skill none and real rule",
    formatUseRecord(fixFindingRecord).replace(
      '"skill": "test-design"',
      '"skill": "none"',
    ),
    { problem: "unparseable", field: "rule" },
  ],
  [
    "format 2 fix finding with real skill and rule none",
    formatUseRecord(fixFindingRecord).replace(
      '"rule": "decide.own-data"',
      '"rule": "none"',
    ),
    { problem: "unparseable", field: "rule" },
  ],
])("%s is refused with its field", (_name, text, expected) => {
  const parsed: unknown = parseUseRecord(text);
  expect(parsed).toEqual({ ok: false, ...expected });
});

function checkFieldCorruptions(
  record: UseRecord,
  fieldName: string,
  corruptValue: unknown,
): void {
  const parsed: unknown = JSON.parse(formatUseRecord(record));
  if (typeof parsed !== "object" || parsed === null)
    throw new Error("Expected JSON object.");
  const entries = Object.entries(parsed);
  const base = Object.fromEntries(entries);
  expect(
    parseUseRecord(JSON.stringify({ ...base, [fieldName]: corruptValue })),
  ).toEqual({ ok: false, problem: "unparseable", field: fieldName });
  const withoutField = Object.fromEntries(
    entries.filter(([key]) => key !== fieldName),
  );
  expect(parseUseRecord(JSON.stringify(withoutField))).toEqual({
    ok: false,
    problem: "unparseable",
    field: fieldName,
  });
}

const reviewFieldCorruptions: readonly (readonly [string, unknown])[] = [
  ["time", "not-a-timestamp"],
  ["session", { kind: "known", id: "" }],
  ["skill", "none"],
  ["repository", { kind: "known", id: "bad repo" }],
  ["note", "x".repeat(501)],
  ["reviewed", "abc1234"],
  ["cleanRules", ["not-a-rule"]],
];

test.each(reviewFieldCorruptions)(
  "format 2 review record with corrupt or missing %s is refused naming %s",
  (fieldName, corruptValue) => {
    checkFieldCorruptions(reviewRecord, fieldName, corruptValue);
  },
);

const reviewFindingFieldCorruptions: readonly (readonly [string, unknown])[] = [
  ["source", "other"],
  ["priority", "P2"],
  ["rule", "none"],
  ["gap", "vague"],
  ["why", ""],
  ["file", "../escape.ts"],
  ["line", 0],
  ["introducedBy", "abc1234"],
];

test.each(reviewFindingFieldCorruptions)(
  "format 2 review finding with corrupt or missing %s is refused naming %s",
  (fieldName, corruptValue) => {
    checkFieldCorruptions(reviewFindingRecord, fieldName, corruptValue);
  },
);

const fixFindingFieldCorruptions: readonly (readonly [string, unknown])[] = [
  ["source", "bot"],
  ["priority", "P3"],
  ["rule", "not-a-rule"],
  ["gap", "unknown"],
  ["why", "   "],
  ["file", "/abs/path.ts"],
  ["line", -1],
  ["introducedBy", 123],
  ["fixedIn", "abc1234"],
  ["finding", "not-a-url"],
  ["expected", ""],
  ["actual", ""],
];

test.each(fixFindingFieldCorruptions)(
  "format 2 fix finding with corrupt or missing %s is refused naming %s",
  (fieldName, corruptValue) => {
    checkFieldCorruptions(fixFindingRecord, fieldName, corruptValue);
  },
);
