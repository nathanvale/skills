import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  baseEnv,
  containing,
  envelopeOf,
  runCli,
} from "@repo/use-records/testing";

import { inState, plant, record, recordV2 } from "./support/records.ts";

setDefaultTimeout(60_000);

const skillFolder = join(import.meta.dir, "..");
const cli = join(skillFolder, "dist", "cli.mjs");

function list(state: string, ...extra: readonly string[]): unknown {
  const ran = runCli(cli, ["pattern", "list", ...extra, "--json"], {
    cwd: state,
    env: baseEnv(state),
  });
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

const summary = (name: string, session: string | null = "s1") => ({
  name: `test-design/${name}`,
  kind: "build",
  time: "2026-12-03T09:33:00.000Z",
  session,
  origin: session === null ? null : { kind: "session", id: session },
  repository: "example/widgets",
  note: "Fixture.",
  selfReportedFilesOpened: ["SKILL.md"],
});

const defaultSkills = [
  "node-design",
  "none",
  "test-design",
  "typescript-design",
] as const;

describe("skills-retro pattern list reads every skill's records folder", () => {
  test("a state root with no records folders reports each folder missing, not empty", () => {
    inState((state) => {
      expect(list(state)).toEqual({
        exitCode: 0,
        envelope: containing({
          message:
            "0 patterns, 0 candidates and 0 cross-skill patterns from 0 records; 0 records refused; 4 records folders missing (node-design, none, test-design, typescript-design); 0 leftover temp files ignored.",
          result: containing({
            causeCode: "SUCCESS_UNCHANGED",
            data: {
              stateRoot: state,
              folders: defaultSkills.map((skill) => ({
                skill,
                folder: join(state, skill, "records"),
                status: "missing",
              })),
              threshold: 2,
              patterns: [],
              candidates: [],
              unattributed: [],
              crossSkill: [],
              noneFindings: [],
              usageBaseline: [],
              orphans: { reviews: [], reviewFindings: [], fixFindings: [] },
              filesOpened: [],
              unknownRecords: [],
            },
          }),
        }),
      });
    });
  });

  test("an empty records folder is read as empty, and only the others are missing", () => {
    inState((state) => {
      plant(state, "test-design", {});
      expect(list(state)).toMatchObject({
        envelope: {
          message:
            "0 patterns, 0 candidates and 0 cross-skill patterns from 0 records; 0 records refused; 3 records folders missing (node-design, none, typescript-design); 0 leftover temp files ignored.",
          result: {
            data: {
              folders: [
                { skill: "node-design", status: "missing" },
                { skill: "none", status: "missing" },
                {
                  skill: "test-design",
                  status: "read",
                  records: 0,
                  temps: 0,
                  refused: [],
                },
                { skill: "typescript-design", status: "missing" },
              ],
            },
          },
        },
      });
    });
  });

  test("corrupt, oversized and unknown-format records and a leftover temp file are counted and named, beside the records that read", () => {
    inState((state) => {
      plant(state, "test-design", {
        "a.json": record({}),
        "b.json": record({ session: "s2" }),
        "corrupt.json": "{ not json",
        "oversized.json": `${record({}).slice(0, -2)}${" ".repeat(16_384)}}\n`,
        "future.json": JSON.stringify({ format: 3, anything: true }),
        "missing-field.json": JSON.stringify({ format: 1, time: "now" }),
        ".c.json.tmp": record({}),
      });
      expect(list(state)).toMatchObject({
        exitCode: 0,
        envelope: {
          message:
            "1 pattern, 0 candidates and 0 cross-skill patterns from 2 records; 4 records refused (2 unparseable, 1 oversized, 1 unknown-format); 3 records folders missing (node-design, none, typescript-design); 1 leftover temp file ignored.",
          result: {
            data: {
              folders: [
                { skill: "node-design", status: "missing" },
                { skill: "none", status: "missing" },
                {
                  skill: "test-design",
                  status: "read",
                  records: 2,
                  temps: 1,
                  refused: [
                    { name: "corrupt.json", problem: "unparseable" },
                    { name: "future.json", problem: "unknown-format" },
                    { name: "missing-field.json", problem: "unparseable" },
                    { name: "oversized.json", problem: "oversized" },
                  ],
                },
                { skill: "typescript-design", status: "missing" },
              ],
              patterns: [
                {
                  signature: "test-design:row.races:not-reached",
                  origins: 2,
                  records: [summary("a.json"), summary("b.json", "s2")],
                },
              ],
            },
          },
        },
      });
    });
  });

  test("a record whose time has the right shape but names no real instant is counted as unparseable, and the list still runs", () => {
    inState((state) => {
      plant(state, "test-design", {
        "a.json": record({}),
        "month-99.json": record({}).replace("2026-12-03T", "2026-99-03T"),
        "day-32.json": record({}).replace("2026-12-03T", "2026-12-32T"),
        "hour-25.json": record({}).replace("T09:33", "T25:33"),
      });
      expect(list(state)).toMatchObject({
        exitCode: 0,
        envelope: {
          message:
            "0 patterns, 1 candidate and 0 cross-skill patterns from 1 record; 3 records refused (3 unparseable); 3 records folders missing (node-design, none, typescript-design); 0 leftover temp files ignored.",
          result: {
            data: {
              folders: [
                { skill: "node-design", status: "missing" },
                { skill: "none", status: "missing" },
                {
                  skill: "test-design",
                  status: "read",
                  records: 1,
                  temps: 0,
                  refused: [
                    { name: "day-32.json", problem: "unparseable" },
                    { name: "hour-25.json", problem: "unparseable" },
                    { name: "month-99.json", problem: "unparseable" },
                  ],
                },
                { skill: "typescript-design", status: "missing" },
              ],
              candidates: [{ records: [summary("a.json")] }],
            },
          },
        },
      });
    });
  });

  test("a record exactly at the 16,384-byte cap is read", () => {
    inState((state) => {
      const body = record({});
      const padded = `${body.slice(0, -2)}${" ".repeat(16_384 - Buffer.byteLength(body))}}\n`;
      expect(Buffer.byteLength(padded)).toBe(16_384);
      plant(state, "test-design", { "a.json": padded });
      expect(list(state)).toMatchObject({
        envelope: {
          result: {
            data: { candidates: [{ records: [summary("a.json")] }] },
          },
        },
      });
    });
  });

  test("a folder holding a format 1 record and a format 2 build record reads both, while format 3 is unknown-format", () => {
    inState((state) => {
      plant(state, "test-design", {
        "a-v1.json": record({ session: "s1" }),
        "b-v2.json": recordV2({ session: "s2", commits: ["c".repeat(40)] }),
        "c-v3.json": JSON.stringify({ format: 3, kind: "build" }),
      });
      expect(list(state)).toMatchObject({
        exitCode: 0,
        envelope: {
          message:
            "1 pattern, 0 candidates and 0 cross-skill patterns from 2 records; 1 record refused (1 unknown-format); 3 records folders missing (node-design, none, typescript-design); 0 leftover temp files ignored.",
          result: {
            data: {
              folders: [
                { skill: "node-design", status: "missing" },
                { skill: "none", status: "missing" },
                {
                  skill: "test-design",
                  status: "read",
                  records: 2,
                  temps: 0,
                  refused: [{ name: "c-v3.json", problem: "unknown-format" }],
                },
                { skill: "typescript-design", status: "missing" },
              ],
              patterns: [
                {
                  signature: "test-design:row.races:not-reached",
                  origins: 2,
                  records: [
                    summary("a-v1.json", "s1"),
                    summary("b-v2.json", "s2"),
                  ],
                },
              ],
            },
          },
        },
      });
    });
  });

  test("malformed format 2 records report the offending field in pattern list --json", () => {
    inState((state) => {
      const parsed: unknown = JSON.parse(recordV2({}));
      if (typeof parsed !== "object" || parsed === null)
        throw new Error("Expected JSON object.");
      const entries = Object.entries(parsed);
      const base = Object.fromEntries(entries);
      const withoutKind = Object.fromEntries(
        entries.filter(([key]) => key !== "kind"),
      );
      const withoutCommits = Object.fromEntries(
        entries.filter(([key]) => key !== "commits"),
      );
      plant(state, "test-design", {
        "a-future-kind.json": JSON.stringify({ ...base, kind: "future" }),
        "b-missing-kind.json": JSON.stringify(withoutKind),
        "c-bad-commits.json": JSON.stringify({ ...base, commits: ["ABC"] }),
        "d-missing-commits.json": JSON.stringify(withoutCommits),
        "e-bad-mode.json": JSON.stringify({ ...base, mode: "invalid" }),
      });
      expect(list(state)).toMatchObject({
        exitCode: 0,
        envelope: {
          message:
            "0 patterns, 0 candidates and 0 cross-skill patterns from 0 records; 5 records refused (4 unparseable, 1 unknown-format); 3 records folders missing (node-design, none, typescript-design); 0 leftover temp files ignored.",
          result: {
            data: {
              folders: [
                { skill: "node-design", status: "missing" },
                { skill: "none", status: "missing" },
                {
                  skill: "test-design",
                  status: "read",
                  records: 0,
                  temps: 0,
                  refused: [
                    {
                      name: "a-future-kind.json",
                      problem: "unknown-format",
                      field: "kind",
                    },
                    {
                      name: "b-missing-kind.json",
                      problem: "unparseable",
                      field: "kind",
                    },
                    {
                      name: "c-bad-commits.json",
                      problem: "unparseable",
                      field: "commits",
                    },
                    {
                      name: "d-missing-commits.json",
                      problem: "unparseable",
                      field: "commits",
                    },
                    {
                      name: "e-bad-mode.json",
                      problem: "unparseable",
                      field: "mode",
                    },
                  ],
                },
                { skill: "typescript-design", status: "missing" },
              ],
            },
          },
        },
      });
    });
  });

  test("format 2 review and finding records are read and counted without crashing", () => {
    inState((state) => {
      const sha = "a".repeat(40);
      plant(state, "test-design", {
        "a-build.json": record({}),
        "b-review.json": JSON.stringify({
          format: 2,
          kind: "review",
          time: "2026-12-05T09:00:00.000Z",
          session: { kind: "known", id: "rev-1" },
          repository: { kind: "known", id: "example/widgets" },
          skill: "test-design",
          note: "",
          reviewed: sha,
          cleanRules: ["decide.own-data"],
        }),
        "c-finding.json": JSON.stringify({
          format: 2,
          kind: "finding",
          source: "review",
          time: "2026-12-05T09:01:00.000Z",
          session: { kind: "known", id: "rev-1" },
          repository: { kind: "known", id: "example/widgets" },
          skill: "test-design",
          note: "",
          priority: "P0",
          rule: "row.races",
          gap: "not-reached",
          why: "Missed a race.",
          file: "src/app.ts",
          line: 10,
          introducedBy: sha,
        }),
      });
      expect(list(state)).toMatchObject({
        exitCode: 0,
        envelope: {
          message:
            "1 pattern, 0 candidates and 0 cross-skill patterns from 3 records; 0 records refused; 3 records folders missing (node-design, none, typescript-design); 0 leftover temp files ignored.",
        },
      });
    });
  });

  test("a gap kind on one rule family in two skills is a cross-skill pattern", () => {
    inState((state) => {
      plant(state, "test-design", { "a.json": record({}) });
      plant(state, "node-design", {
        "b.json": record({ rule: "row.child-process-cost" }, "node-design"),
      });
      expect(list(state)).toMatchObject({
        envelope: {
          result: {
            data: {
              crossSkill: [
                {
                  key: "row:not-reached",
                  skills: ["node-design", "test-design"],
                  origins: 1,
                  signatures: [
                    "node-design:row.child-process-cost:not-reached",
                    "test-design:row.races:not-reached",
                  ],
                },
              ],
            },
          },
        },
      });
    });
  });

  test("--threshold 3 keeps two sessions a candidate", () => {
    inState((state) => {
      plant(state, "test-design", {
        "a.json": record({}),
        "b.json": record({ session: "s2" }),
      });
      expect(list(state, "--threshold", "3")).toMatchObject({
        envelope: {
          result: {
            data: {
              threshold: 3,
              patterns: [],
              candidates: [{ origins: 2 }],
            },
          },
        },
      });
    });
  });

  test("--threshold 0 is refused by the kernel and reads nothing", () => {
    inState((state) => {
      expect(list(state, "--threshold", "0")).toMatchObject({
        exitCode: 2,
        envelope: { result: { causeCode: "USAGE_INVALID_INVOCATION" } },
      });
    });
  });

  test("a relative NATHANVALE_SKILLS_STATE_HOME is refused by name", () => {
    inState((state) => {
      const ran = runCli(cli, ["pattern", "list", "--json"], {
        cwd: state,
        env: { ...baseEnv(state), NATHANVALE_SKILLS_STATE_HOME: "relative" },
      });
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: 3,
        envelope: {
          message:
            "NATHANVALE_SKILLS_STATE_HOME: NATHANVALE_SKILLS_STATE_HOME is relative, which is not an absolute path. Repair: Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute path, or set HOME, then run skills-retro again.",
          result: { causeCode: "DOMAIN_RETRO_STATE_ROOT_INVALID" },
        },
      });
    });
  });
});

test("skills-retro SKILL.md describes candidates by threshold and covers unattributed groups", () => {
  const skill = readFileSync(join(skillFolder, "SKILL.md"), "utf8");
  expect(skill).toContain("fewer distinct origins than the threshold");
  expect(skill).not.toContain("one session so far");
  expect(skill).toContain("**Unattributed groups**");
  expect(skill).toMatch(/Done when[\s\S]*unattributed group/);
});

test("a copy of skills-retro without node_modules lists patterns from an unrelated folder", () => {
  const sterile = testFolder("portable-retro-");
  const elsewhere = testFolder("unrelated-cwd-");
  const state = testFolder("retro-state-");
  try {
    const copy = join(sterile, "skills", "engineering", "skills-retro");
    cpSync(skillFolder, copy, {
      recursive: true,
      filter: (path) =>
        !relative(skillFolder, path).split(sep).includes("node_modules"),
    });
    const ledgerSkill = join(sterile, "skills", "engineering", "test-design");
    mkdirSync(ledgerSkill, { recursive: true });
    writeFileSync(
      join(ledgerSkill, "rule-ledger.json"),
      JSON.stringify({ active: ["row.races"], retired: [] }),
    );
    plant(state, "test-design", { "a.json": record({}) });
    const ran = runCli(
      join(copy, "dist", "cli.mjs"),
      ["pattern", "list", "--json"],
      {
        cwd: elsewhere,
        env: baseEnv(state),
      },
    );
    expect({ exitCode: ran.exitCode, envelope: envelopeOf(ran) }).toMatchObject(
      {
        exitCode: 0,
        envelope: {
          result: { data: { candidates: [{ records: [summary("a.json")] }] } },
        },
      },
    );
  } finally {
    for (const path of [sterile, elsewhere, state])
      rmSync(path, { recursive: true, force: true });
  }
});
