import { expect, test } from "bun:test";
import type { UseRecord } from "../src/use-record.ts";
import {
  formatUseRecord,
  instant,
  note,
  parseUseRecord,
  repositoryId,
  ruleId,
  sessionId,
  skillName,
} from "../src/use-record.ts";

function must<T>(
  parsed: { ok: true; value: T } | { ok: false; reason: string },
): T {
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

const written: UseRecord = {
  format: 1,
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
  note: must(note('A note with é and a quote ".')),
};

test("every record report add can write reads back as the same record", () => {
  expect(parseUseRecord(formatUseRecord(written))).toEqual({
    ok: true,
    value: written,
  });
});

test.each([
  ["format 2", '{"format":2}', "unknown-format"],
  ["no format", '{"time":"x"}', "unparseable"],
  ["format as text", '{"format":"1"}', "unparseable"],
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
