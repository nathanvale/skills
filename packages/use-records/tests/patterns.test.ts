import { describe, expect, test } from "bun:test";
import { findPatterns } from "../src/patterns.ts";
import type { GapKind, UseRecord } from "../src/use-record.ts";
import {
  instant,
  note,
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

type Use = {
  readonly name: string;
  readonly skill?: string;
  readonly session?: string | null;
  readonly repository?: string | null;
  readonly gap?: GapKind | null;
  readonly rule?: string;
};

function use(spec: Use): { name: string; record: UseRecord } {
  const rule = must(ruleId(spec.rule ?? "row.races"));
  const gap = spec.gap === undefined ? "not-reached" : spec.gap;
  return {
    name: spec.name,
    record: {
      format: 2,
      kind: "build",
      time: must(instant("2026-12-03T09:33:00.000Z")),
      session:
        spec.session === null
          ? { kind: "unknown" }
          : { kind: "known", id: must(sessionId(spec.session ?? "s1")) },
      skill: must(skillName(spec.skill ?? "test-design")),
      mode: "steer",
      taskKind: "other",
      rulesUsed: [rule],
      filesOpened: [],
      outcome:
        gap === null
          ? { kind: "clean" }
          : {
              kind: "gap",
              gap:
                gap === "missing-rule"
                  ? { kind: gap, nearest: rule }
                  : { kind: gap, rule },
            },
      pushback: "none",
      repository:
        spec.repository === null
          ? { kind: "unknown" }
          : {
              kind: "known",
              id: must(repositoryId(spec.repository ?? "example/widgets")),
            },
      commits: "unknown",
      note: must(note(`Use ${spec.name}.`)),
    },
  };
}

function summary(name: string, session: string | null = "s1") {
  return {
    name,
    kind: "build",
    time: "2026-12-03T09:33:00.000Z",
    session,
    origin: session === null ? null : { kind: "session", id: session },
    repository: "example/widgets",
    note: `Use ${name}.`,
    selfReportedFilesOpened: [],
  };
}

function group(
  signature: string,
  origins: number,
  records: readonly ReturnType<typeof summary>[],
  repositories = 1,
) {
  const [skill = "", rule = "", gap = ""] = signature.split(":");
  return { signature, skill, rule, gap, origins, repositories, records };
}

const races = "test-design:row.races:not-reached";

type Expected = {
  readonly patterns?: readonly unknown[];
  readonly candidates?: readonly unknown[];
  readonly unattributed?: readonly unknown[];
  readonly crossSkill?: readonly unknown[];
};

const cases: readonly (readonly [
  string,
  readonly ReturnType<typeof use>[],
  number,
  Expected,
])[] = [
  ["no records", [], 2, {}],
  [
    "one record is a candidate",
    [use({ name: "a" })],
    2,
    { candidates: [group(races, 1, [summary("a")])] },
  ],
  [
    "two records in one session stay a candidate",
    [use({ name: "a" }), use({ name: "b" })],
    2,
    { candidates: [group(races, 1, [summary("a"), summary("b")])] },
  ],
  [
    "two sessions make a pattern",
    [use({ name: "a" }), use({ name: "b", session: "s2" })],
    2,
    {
      patterns: [group(races, 2, [summary("a"), summary("b", "s2")])],
    },
  ],
  [
    "three records over two sessions count two",
    [
      use({ name: "a" }),
      use({ name: "b", session: "s2" }),
      use({ name: "c", session: "s2" }),
    ],
    2,
    {
      patterns: [
        group(races, 2, [summary("a"), summary("b", "s2"), summary("c", "s2")]),
      ],
    },
  ],
  [
    "one session with two signatures gives two candidates",
    [use({ name: "a" }), use({ name: "b", rule: "decide.own-data" })],
    2,
    {
      candidates: [
        group("test-design:decide.own-data:not-reached", 1, [summary("b")]),
        group(races, 1, [summary("a")]),
      ],
    },
  ],
  [
    "the same rule with another gap kind is another signature",
    [use({ name: "a" }), use({ name: "b", session: "s2", gap: "unclear" })],
    2,
    {
      candidates: [
        group(races, 1, [summary("a")]),
        group("test-design:row.races:unclear", 1, [summary("b", "s2")]),
      ],
    },
  ],
  [
    "the same signature in two skills is a cross-skill pattern",
    [use({ name: "a" }), use({ name: "b", skill: "node-design" })],
    2,
    {
      candidates: [
        group("node-design:row.races:not-reached", 1, [summary("b")]),
        group(races, 1, [summary("a")]),
      ],
      crossSkill: [
        {
          key: "row:not-reached",
          family: "row",
          gap: "not-reached",
          skills: ["node-design", "test-design"],
          origins: 1,
          signatures: ["node-design:row.races:not-reached", races],
        },
      ],
    },
  ],
  [
    "two missing-rule gaps with different nearest rules are no pattern",
    [
      use({ name: "a", gap: "missing-rule" }),
      use({
        name: "b",
        session: "s2",
        gap: "missing-rule",
        rule: "row.time",
      }),
    ],
    2,
    {
      candidates: [
        group("test-design:row.races:missing-rule", 1, [summary("a")]),
        group("test-design:row.time:missing-rule", 1, [summary("b", "s2")]),
      ],
    },
  ],
  [
    "a rule id no ledger defines any more is still read",
    [
      use({ name: "a", rule: "decide.retired-rule" }),
      use({ name: "b", session: "s2", rule: "decide.retired-rule" }),
    ],
    2,
    {
      patterns: [
        group("test-design:decide.retired-rule:not-reached", 2, [
          summary("a"),
          summary("b", "s2"),
        ]),
      ],
    },
  ],
  [
    "unknown sessions never count",
    [
      use({ name: "a", session: null }),
      use({ name: "b", session: null }),
      use({ name: "c", rule: "row.time" }),
      use({ name: "d", rule: "row.time", session: null }),
    ],
    2,
    {
      candidates: [
        group("test-design:row.time:not-reached", 1, [
          summary("c"),
          summary("d", null),
        ]),
      ],
      unattributed: [group(races, 0, [summary("a", null), summary("b", null)])],
    },
  ],
  [
    "a skill whose records have unknown sessions only does not make a cross-skill pattern",
    [
      use({ name: "a" }),
      use({ name: "b", skill: "node-design", session: null }),
    ],
    2,
    {
      candidates: [group(races, 1, [summary("a")])],
      unattributed: [
        group("node-design:row.races:not-reached", 0, [summary("b", null)]),
      ],
    },
  ],
  ["clean records have no signature", [use({ name: "a", gap: null })], 2, {}],
  [
    "threshold one: one session is a pattern",
    [use({ name: "a" })],
    1,
    { patterns: [group(races, 1, [summary("a")])] },
  ],
  [
    "threshold three: two sessions stay a candidate",
    [use({ name: "a" }), use({ name: "b", session: "s2" })],
    3,
    {
      candidates: [group(races, 2, [summary("a"), summary("b", "s2")])],
    },
  ],
  [
    "threshold three: three sessions are a pattern",
    [
      use({ name: "a" }),
      use({ name: "b", session: "s2" }),
      use({ name: "c", session: "s3" }),
    ],
    3,
    {
      patterns: [
        group(races, 3, [summary("a"), summary("b", "s2"), summary("c", "s3")]),
      ],
    },
  ],
  [
    "patterns rank by sessions, then repositories, then signature",
    [
      use({ name: "a", rule: "row.time" }),
      use({ name: "b", rule: "row.time", session: "s2" }),
      use({ name: "c", rule: "row.time", session: "s3" }),
      use({ name: "d", rule: "row.b" }),
      use({ name: "e", rule: "row.b", session: "s2", repository: "a/b" }),
      use({ name: "f", rule: "row.a" }),
      use({ name: "g", rule: "row.a", session: "s2" }),
      use({ name: "h" }),
      use({ name: "i", session: "s2" }),
    ],
    2,
    {
      patterns: [
        group("test-design:row.time:not-reached", 3, [
          summary("a"),
          summary("b", "s2"),
          summary("c", "s3"),
        ]),
        group(
          "test-design:row.b:not-reached",
          2,
          [summary("d"), { ...summary("e", "s2"), repository: "a/b" }],
          2,
        ),
        group("test-design:row.a:not-reached", 2, [
          summary("f"),
          summary("g", "s2"),
        ]),
        group(races, 2, [summary("h"), summary("i", "s2")]),
      ],
    },
  ],
];

describe("findPatterns", () => {
  test.each(cases)("%s", (_name, records, threshold, expected) => {
    const report = findPatterns(records, threshold);
    const actual: unknown = {
      threshold: report.threshold,
      patterns: report.patterns,
      candidates: report.candidates,
      unattributed: report.unattributed,
      crossSkill: report.crossSkill,
    };
    expect(actual).toEqual({
      threshold,
      patterns: expected.patterns ?? [],
      candidates: expected.candidates ?? [],
      unattributed: expected.unattributed ?? [],
      crossSkill: expected.crossSkill ?? [],
    });
  });
});
