import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  cleanBuildRecord,
  fixFindingRecord,
  plantDecemberEscapes,
  reviewFindingRecord,
  reviewRecord,
  shas,
} from "./support/december-escapes.ts";
import { inState, plant, record } from "./support/records.ts";
import { runList } from "./support/retro-output.ts";

setDefaultTimeout(60_000);

describe("skills-retro joins build, review and finding records by commit", () => {
  test("1. the 8 anonymised 5 December escapes plus three clean runs give the expected patterns and none count; removing one origin drops the pattern", () => {
    inState((state) => {
      plantDecemberEscapes(state);
      const { exitCode, data } = runList(state);
      expect(exitCode).toBe(0);
      expect(data.patterns.map((p) => p.signature)).toEqual([
        "test-design:decide.cases-from-spec:not-reached",
      ]);
      expect(data.patterns[0]?.origins).toBe(2);
      expect(data.patterns[0]?.records.map((r) => r.origin)).toEqual([
        { kind: "session", id: "run-fix-1" },
        { kind: "session", id: "run-build-1" },
      ]);
      expect(data.noneFindings.map((n) => n.name)).toEqual([
        "none/01-e4b-fix.json",
        "none/02-e4d-fix.json",
      ]);
      const allSignatures = [
        ...data.patterns,
        ...data.candidates,
        ...data.unattributed,
      ].map((g) => g.signature);
      expect(allSignatures.some((sig) => sig.startsWith("none:"))).toBe(false);

      const e1Candidate = data.candidates.find(
        (c) => c.signature === "test-design:check.silent-zero:not-reached",
      );
      expect(e1Candidate?.origins).toBe(1);
      expect(e1Candidate?.records).toHaveLength(1);
      expect(e1Candidate?.records[0]?.matchedSources).toEqual([
        "review",
        "fix",
      ]);

      const flaggedSessions = new Set(
        [...data.patterns, ...data.candidates]
          .flatMap((g) => g.records)
          .flatMap((r): string[] =>
            r.origin?.kind === "session" && r.origin.id !== undefined
              ? [r.origin.id]
              : [],
          ),
      );
      expect(flaggedSessions.has("run-clean-1")).toBe(false);
      expect(flaggedSessions.has("run-clean-2")).toBe(false);
      expect(flaggedSessions.has("run-clean-3")).toBe(false);
    });

    inState((state) => {
      plantDecemberEscapes(state, { omitE2a: true });
      const { exitCode, data } = runList(state);
      expect(exitCode).toBe(0);
      expect(data.patterns).toEqual([]);
      const dropped = data.candidates.find(
        (c) => c.signature === "test-design:decide.cases-from-spec:not-reached",
      );
      expect(dropped?.origins).toBe(1);
    });
  });

  test("2. two pre-record escapes from different introducing commits form a pattern; two from one commit do not", () => {
    inState((state) => {
      plant(state, "test-design", {
        "a.json": fixFindingRecord({
          skill: "test-design",
          session: "fixer-1",
          rule: "row.crash-consistency",
          gap: "unclear",
          why: "Missing fsync in store A.",
          file: "src/store-a.ts",
          line: 10,
          introducedBy: shas.preE4a,
          fixedIn: shas.fixDone1,
          finding: "https://example.test/example/ledger/pull/1#a",
          expected: "Temp file fsynced.",
          actual: "No fsync.",
          time: "2026-12-05T05:00:00.000Z",
        }),
        "b.json": fixFindingRecord({
          skill: "test-design",
          session: "fixer-2",
          rule: "row.crash-consistency",
          gap: "unclear",
          why: "Missing fsync in store B.",
          file: "src/store-b.ts",
          line: 20,
          introducedBy: shas.preE4c,
          fixedIn: shas.fixDone2,
          finding: "https://example.test/example/ledger/pull/2#b",
          expected: "Folder fsynced.",
          actual: "No fsync.",
          time: "2026-12-05T05:01:00.000Z",
        }),
      });
      const { exitCode, data } = runList(state);
      expect(exitCode).toBe(0);
      expect(data.patterns).toHaveLength(1);
      expect(data.patterns[0]?.signature).toBe(
        "test-design:row.crash-consistency:unclear",
      );
      expect(data.patterns[0]?.origins).toBe(2);
    });

    inState((state) => {
      plant(state, "test-design", {
        "a.json": fixFindingRecord({
          skill: "test-design",
          session: "fixer-1",
          rule: "row.crash-consistency",
          gap: "unclear",
          why: "Missing fsync in store A.",
          file: "src/store-a.ts",
          line: 10,
          introducedBy: shas.preE4a,
          fixedIn: shas.fixDone1,
          finding: "https://example.test/example/ledger/pull/1#a",
          expected: "Temp file fsynced.",
          actual: "No fsync.",
          time: "2026-12-05T05:00:00.000Z",
        }),
        "b.json": fixFindingRecord({
          skill: "test-design",
          session: "fixer-2",
          rule: "row.crash-consistency",
          gap: "unclear",
          why: "Missing fsync in store B from same commit.",
          file: "src/store-b.ts",
          line: 20,
          introducedBy: shas.preE4a,
          fixedIn: shas.fixDone2,
          finding: "https://example.test/example/ledger/pull/2#b",
          expected: "Folder fsynced.",
          actual: "No fsync.",
          time: "2026-12-05T05:01:00.000Z",
        }),
      });
      const { exitCode, data } = runList(state);
      expect(exitCode).toBe(0);
      expect(data.patterns).toEqual([]);
      expect(data.candidates).toHaveLength(1);
      expect(data.candidates[0]?.origins).toBe(1);
    });
  });

  test("3. review and fix findings sharing introducing commit, file and rule count once; unknown introducing commit never merges; orphans are reported", () => {
    inState((state) => {
      plant(state, "test-design", {
        "01-matched-review.json": reviewFindingRecord({
          skill: "test-design",
          session: "rev-1",
          rule: "decide.own-data",
          gap: "not-reached",
          why: "Shared temp path across tests.",
          file: "src/shared.ts",
          line: 12,
          introducedBy: shas.build1,
          time: "2026-12-05T06:00:00.000Z",
        }),
        "02-matched-fix.json": fixFindingRecord({
          skill: "test-design",
          session: "fix-1",
          rule: "decide.own-data",
          gap: "not-reached",
          why: "Shared temp path across tests.",
          file: "src/shared.ts",
          line: 12,
          introducedBy: shas.build1,
          fixedIn: shas.fixDone1,
          finding: "https://example.test/example/ledger/pull/10#1",
          expected: "Isolated folder per test.",
          actual: "Shared folder.",
          time: "2026-12-05T06:05:00.000Z",
        }),
        "03-unknown-review.json": reviewFindingRecord({
          skill: "test-design",
          session: "rev-2",
          rule: "row.races",
          gap: "not-reached",
          why: "Sleep used instead of barrier.",
          file: "src/wait.ts",
          line: 5,
          introducedBy: "unknown",
          time: "2026-12-05T06:10:00.000Z",
        }),
        "04-unknown-fix.json": fixFindingRecord({
          skill: "test-design",
          session: "fix-2",
          rule: "row.races",
          gap: "not-reached",
          why: "Sleep used instead of barrier.",
          file: "src/wait.ts",
          line: 5,
          introducedBy: "unknown",
          fixedIn: shas.fixDone2,
          finding: "https://example.test/example/ledger/pull/10#2",
          expected: "Event barrier.",
          actual: "Fixed sleep.",
          time: "2026-12-05T06:15:00.000Z",
        }),
        "05-orphan-review-record.json": reviewRecord({
          skill: "test-design",
          session: "rev-3",
          reviewed: shas.preE3,
          cleanRules: ["decide.own-data"],
          time: "2026-12-05T06:20:00.000Z",
        }),
        "06-orphan-review-finding.json": reviewFindingRecord({
          skill: "test-design",
          session: "rev-3",
          rule: "check.silent-zero",
          gap: "unclear",
          why: "Empty list passed vacuously.",
          file: "src/list.ts",
          line: 9,
          introducedBy: shas.preE3,
          time: "2026-12-05T06:21:00.000Z",
        }),
        "07-orphan-fix-finding.json": fixFindingRecord({
          skill: "test-design",
          session: "fix-3",
          rule: "row.table-cases",
          gap: "missing-rule",
          why: "Round-trip case missing.",
          file: "src/codec.ts",
          line: 40,
          introducedBy: shas.preE4a,
          fixedIn: shas.fixDone3,
          finding: "https://example.test/example/ledger/pull/10#3",
          expected: "Writer output parses back.",
          actual: "Reader rejected output.",
          time: "2026-12-05T06:22:00.000Z",
        }),
      });

      const { exitCode, data } = runList(state);
      expect(exitCode).toBe(0);

      const matched = data.candidates.find(
        (c) => c.signature === "test-design:decide.own-data:not-reached",
      );
      expect(matched?.records).toHaveLength(1);
      expect(matched?.records[0]?.matchedSources).toEqual(["review", "fix"]);
      expect(matched?.records[0]?.matchedRecords).toEqual([
        "test-design/01-matched-review.json",
        "test-design/02-matched-fix.json",
      ]);

      const unmerged = data.unattributed.find(
        (u) => u.signature === "test-design:row.races:not-reached",
      );
      expect(unmerged?.origins).toBe(0);
      expect(unmerged?.records).toHaveLength(2);

      expect(data.orphans.reviews.map((r) => r.name)).toEqual([
        "test-design/05-orphan-review-record.json",
      ]);
      expect(data.orphans.reviewFindings.map((r) => r.name)).toEqual([
        "test-design/03-unknown-review.json",
        "test-design/06-orphan-review-finding.json",
      ]);
      expect(data.orphans.fixFindings.map((r) => r.name)).toEqual([
        "test-design/04-unknown-fix.json",
        "test-design/07-orphan-fix-finding.json",
      ]);
      expect(
        data.candidates.some(
          (c) => c.signature === "test-design:check.silent-zero:unclear",
        ),
      ).toBe(true);
      expect(
        data.candidates.some(
          (c) => c.signature === "test-design:row.table-cases:missing-rule",
        ),
      ).toBe(true);
      expect(data.unknownRecords.map((u) => u.name)).toEqual([
        "test-design/03-unknown-review.json",
        "test-design/04-unknown-fix.json",
      ]);
    });
  });

  test("4. none escapes are read from <root>/none/records even though none has no ledger", () => {
    inState((state) => {
      plant(state, "none", {
        "escape-1.json": fixFindingRecord({
          skill: "none",
          session: "fix-1",
          rule: "none",
          gap: "missing-rule",
          why: "Outside design skill scope.",
          file: "src/guard.ts",
          line: 12,
          introducedBy: shas.preE4b,
          fixedIn: shas.fixDone1,
          finding: "https://example.test/example/ledger/pull/11#1",
          expected: "Guard blocks link escape.",
          actual: "Link escaped root.",
          time: "2026-12-05T07:00:00.000Z",
        }),
      });
      const { exitCode, data } = runList(state);
      expect(exitCode).toBe(0);
      expect(data.folders.find((f) => f.skill === "none")).toMatchObject({
        skill: "none",
        status: "read",
        records: 1,
      });
      expect(data.noneFindings).toHaveLength(1);
      expect(data.noneFindings[0]).toMatchObject({
        name: "none/escape-1.json",
        skill: "none",
        rule: "none",
      });
      expect(data.patterns).toEqual([]);
      expect(data.candidates).toEqual([]);
      expect(data.unattributed).toEqual([]);
    });
  });

  test("5. clean records never form a pattern but appear in the per-rule usage baseline", () => {
    inState((state) => {
      plant(state, "test-design", {
        "c1.json": cleanBuildRecord({
          skill: "test-design",
          session: "s1",
          commits: [shas.clean1],
          rulesUsed: ["decide.own-data", "row.races"],
          time: "2026-12-05T08:00:00.000Z",
        }),
        "c2.json": cleanBuildRecord({
          skill: "test-design",
          session: "s2",
          commits: [shas.clean2],
          rulesUsed: ["decide.own-data"],
          time: "2026-12-05T08:05:00.000Z",
        }),
        "f1.json": fixFindingRecord({
          skill: "test-design",
          session: "fix-1",
          rule: "decide.own-data",
          gap: "not-reached",
          why: "Missed isolation.",
          file: "src/app.ts",
          line: 5,
          introducedBy: shas.build1,
          fixedIn: shas.fixDone1,
          finding: "https://example.test/example/ledger/pull/12#1",
          expected: "Own data.",
          actual: "Shared data.",
          time: "2026-12-05T08:10:00.000Z",
        }),
      });

      const { exitCode, data } = runList(state);
      expect(exitCode).toBe(0);
      expect(data.patterns).toEqual([]);
      expect(data.usageBaseline).toEqual([
        {
          skill: "test-design",
          rule: "decide.own-data",
          used: 2,
          clean: 2,
          missed: 1,
        },
        {
          skill: "test-design",
          rule: "row.races",
          used: 1,
          clean: 1,
          missed: 0,
        },
      ]);
    });
  });

  test("6. a fake installed skill with a rule ledger is listed with no code change; one without a ledger is not", () => {
    const fakeSkillsRoot = testFolder("skills-rt-65-ledgers-");
    try {
      const withLedger = join(fakeSkillsRoot, "experimental", "fake-design");
      const withoutLedger = join(fakeSkillsRoot, "experimental", "prose-only");
      mkdirSync(withLedger, { recursive: true });
      mkdirSync(withoutLedger, { recursive: true });
      writeFileSync(
        join(withLedger, "rule-ledger.json"),
        JSON.stringify({ active: ["decide.sample"], retired: [] }),
      );
      writeFileSync(join(withoutLedger, "SKILL.md"), "# Prose only\n");

      inState((state) => {
        plant(state, "fake-design", {
          "a.json": record(
            { rule: "decide.sample", session: "s1" },
            "fake-design",
          ),
          "b.json": record(
            { rule: "decide.sample", session: "s2" },
            "fake-design",
          ),
        });
        plant(state, "prose-only", {
          "a.json": record(
            { rule: "decide.sample", session: "s1" },
            "prose-only",
          ),
        });

        const { exitCode, data } = runList(state, [], {
          NATHANVALE_SKILLS_DIR: fakeSkillsRoot,
        });
        expect(exitCode).toBe(0);
        expect(data.folders.map((f) => f.skill)).toEqual([
          "fake-design",
          "none",
        ]);
        expect(data.patterns.map((p) => p.signature)).toEqual([
          "fake-design:decide.sample:not-reached",
        ]);
        expect(data.folders.some((f) => f.skill === "prose-only")).toBe(false);
      });
    } finally {
      rmSync(fakeSkillsRoot, { recursive: true, force: true });
    }
  });

  test("7. files opened are shown as the builder's self-reported list, labelled self-reported", () => {
    inState((state) => {
      plant(state, "test-design", {
        "b1.json": cleanBuildRecord({
          skill: "test-design",
          session: "run-1",
          commits: [shas.build1],
          rulesUsed: ["decide.own-data"],
          filesOpened: ["SKILL.md", "report.md"],
          time: "2026-12-05T09:00:00.000Z",
        }),
      });
      const { exitCode, data } = runList(state);
      expect(exitCode).toBe(0);
      expect(data.filesOpened).toEqual([
        {
          record: "test-design/b1.json",
          skill: "test-design",
          session: "run-1",
          source: "self-reported",
          files: ["SKILL.md", "report.md"],
        },
      ]);
    });
  });
});
