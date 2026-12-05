import { expect, test } from "bun:test";
import type { UseRecord } from "../src/use-record.ts";
import {
  formatUseRecord,
  instant,
  note,
  parseFormatTwoUseRecord,
  parseUseRecord,
  repositoryId,
  ruleId,
  sessionId,
  sha,
  skillName,
} from "../src/use-record.ts";

function must<T>(
  parsed: { ok: true; value: T } | { ok: false; reason: string },
): T {
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

const sampleSha = "a".repeat(40);
const secondSha = "b".repeat(40);

const written: UseRecord = {
  format: 2,
  kind: "build",
  time: must(instant("2026-12-03T09:33:00.000Z")),
  session: { kind: "known", id: must(sessionId("session-one")) },
  skill: must(skillName("test-design")),
  mode: "review",
  taskKind: "durable-state",
  rulesUsed: [must(ruleId("decide.own-data")), must(ruleId("row.races"))],
  filesOpened: ["SKILL.md", "review-checklist.md", "situations.md"],
  outcome: {
    kind: "gap",
    gap: { kind: "missing-rule", nearest: must(ruleId("row.races")) },
  },
  pushback: "disagreed",
  repository: { kind: "known", id: must(repositoryId("example/widgets")) },
  commits: [must(sha(sampleSha)), must(sha(secondSha))],
  note: must(note('A note with é and a quote ".')),
};

const formatOneJson = JSON.stringify({
  format: 1,
  time: "2026-12-03T09:33:00.000Z",
  session: { kind: "known", id: "session-one" },
  skill: "test-design",
  mode: "review",
  taskKind: "durable-state",
  rulesUsed: ["decide.own-data", "row.races"],
  filesOpened: ["SKILL.md", "review-checklist.md", "situations.md"],
  outcome: {
    kind: "gap",
    gap: { kind: "missing-rule", nearest: "row.races" },
  },
  pushback: "disagreed",
  repository: { kind: "known", id: "example/widgets" },
  note: 'A note with é and a quote ".',
});

test("every record report add can write reads back as the same record", () => {
  expect(parseUseRecord(formatUseRecord(written))).toEqual({
    ok: true,
    value: written,
  });
  const emptyCommits: UseRecord = { ...written, commits: [] };
  expect(parseUseRecord(formatUseRecord(emptyCommits))).toEqual({
    ok: true,
    value: emptyCommits,
  });
  const unknownCommits: UseRecord = { ...written, commits: "unknown" };
  expect(parseUseRecord(formatUseRecord(unknownCommits))).toEqual({
    ok: true,
    value: unknownCommits,
  });
});

test("a format 1 record reads as a format 2 build record with unknown commits and keeps its review mode", () => {
  expect(parseUseRecord(formatOneJson)).toEqual({
    ok: true,
    value: { ...written, commits: "unknown" },
  });
});

test("a format 1 record fed to the strict format 2 parser fails as unknown-format", () => {
  expect(parseFormatTwoUseRecord(formatOneJson)).toEqual({
    ok: false,
    problem: "unknown-format",
  });
  expect(parseFormatTwoUseRecord(formatUseRecord(written))).toEqual({
    ok: true,
    value: written,
  });
});

test.each([
  ["format 3", '{"format":3}', "unknown-format"],
  [
    "format 2 with unknown kind",
    formatUseRecord(written).replace('"kind": "build"', '"kind": "future"'),
    "unknown-format",
  ],
  [
    "format 2 missing kind",
    JSON.stringify({
      ...JSON.parse(formatUseRecord(written)),
      kind: undefined,
    }),
    "unparseable",
  ],
  [
    "format 2 with null commits",
    formatUseRecord(written).replace(
      `"commits": [\n    "${sampleSha}",\n    "${secondSha}"\n  ]`,
      '"commits": null',
    ),
    "unparseable",
  ],
  [
    "format 2 with short SHA commit",
    formatUseRecord(written).replace(sampleSha, "abc1234"),
    "unparseable",
  ],
  ["no format", '{"time":"x"}', "unparseable"],
  ["format as text", '{"format":"2"}', "unparseable"],
  ["not JSON", "{", "unparseable"],
  ["a JSON list", "[1]", "unparseable"],
  [
    "a file path that climbs out of the skill",
    formatUseRecord(written).replace('"SKILL.md"', '"../SKILL.md"'),
    "unparseable",
  ],
])("%s is refused as %s", (_name, text, problem) => {
  const parsed: unknown = parseUseRecord(text);
  expect(parsed).toEqual({ ok: false, problem });
});

const twoDigits = (value: number): string => String(value).padStart(2, "0");

const outOfRange = (from: number): readonly string[] =>
  Array.from({ length: 100 - from }, (_unused, index) =>
    twoDigits(from + index),
  );

const impossibleTimes: readonly (readonly [string, string])[] = [
  ...["00", ...outOfRange(13)].map(
    (month) => ["month", `2026-${month}-03T09:33:00.000Z`] as const,
  ),
  ...["00", ...outOfRange(32)].map(
    (day) => ["day", `2026-12-${day}T09:33:00.000Z`] as const,
  ),
  ...["2026-02-29", "2026-02-30", "2026-04-31", "2100-02-29"].map(
    (date) => ["day of that month", `${date}T09:33:00.000Z`] as const,
  ),
  ...outOfRange(24).flatMap((hour) => [
    ["hour", `2026-12-03T${hour}:33:00.000Z`] as const,
    ["hour", `2026-12-03T${hour}:00:00.000Z`] as const,
  ]),
  ...outOfRange(60).map(
    (minute) => ["minute", `2026-12-03T09:${minute}:00.000Z`] as const,
  ),
  ...outOfRange(60).map(
    (second) => ["second", `2026-12-03T09:33:${second}.000Z`] as const,
  ),
];

test("the impossible times cover every out-of-range month, day, hour, minute and second", () => {
  const counts = Object.fromEntries(
    ["month", "day", "day of that month", "hour", "minute", "second"].map(
      (part) => [
        part,
        impossibleTimes.filter(([named]) => named === part).length,
      ],
    ),
  );
  expect(counts).toEqual({
    month: 88,
    day: 69,
    "day of that month": 4,
    hour: 152,
    minute: 40,
    second: 40,
  });
});

test.each(impossibleTimes)(
  "a record whose %s cannot exist (%s) is refused as unparseable, never thrown",
  (_part, time) => {
    const text = formatUseRecord(written).replace(
      "2026-12-03T09:33:00.000Z",
      time,
    );
    expect(text).toContain(`"time": "${time}"`);
    const parsed: unknown = parseUseRecord(text);
    expect(parsed).toEqual({ ok: false, problem: "unparseable" });
    expect(instant(time)).toEqual({
      ok: false,
      reason: `${time} is not a UTC instant such as 2026-12-03T09:33:00.000Z.`,
    });
  },
);

test.each([
  "2026-01-01T00:00:00.000Z",
  "2026-12-31T23:59:59.999Z",
  "2028-02-29T09:33:00.000Z",
  "2000-02-29T09:33:00.000Z",
])("a record at the real time %s still reads", (time) => {
  const parsed: unknown = parseUseRecord(
    formatUseRecord(written).replace("2026-12-03T09:33:00.000Z", time),
  );
  expect(parsed).toMatchObject({ ok: true, value: { time: { value: time } } });
});
