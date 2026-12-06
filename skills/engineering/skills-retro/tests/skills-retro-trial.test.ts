import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  copyFileSync,
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { baseEnv, containing, runCli } from "@repo/use-records/testing";
import {
  cleanBuildRecord,
  plantDecemberEscapes,
  shas,
} from "./support/december-escapes.ts";
import { plant } from "./support/records.ts";
import {
  envelopeResult,
  initFixtureRepo,
  runFixtureGit,
  writeTrialBatch,
} from "./support/trial-fixture.ts";

setDefaultTimeout(60_000);

const skillFolder = join(import.meta.dir, "..");
const cli = join(skillFolder, "dist", "cli.mjs");

describe("skills-retro trial report", () => {
  test("reports exact literal totals on the 8 December escapes + 3 clean runs in --json and human output, including sterile no-node_modules copy", () => {
    const root = testFolder("retro-trial-december");
    const state = join(root, "state");
    const repo = join(root, "repo");
    const pack = join(repo, "evals", "skill-rules");
    const sterile = join(root, "sterile");
    try {
      initFixtureRepo(repo);
      const tdSkill = join(repo, "skills", "engineering", "test-design");
      mkdirSync(tdSkill, { recursive: true });
      writeFileSync(
        join(tdSkill, "SKILL.md"),
        "- `decide.cases-from-spec` Old wording.\n",
      );
      runFixtureGit(repo, "add", "skills");
      runFixtureGit(repo, "commit", "-q", "-m", "old skills");
      const oldCommit = runFixtureGit(repo, "rev-parse", "HEAD");

      writeFileSync(
        join(tdSkill, "SKILL.md"),
        "- `decide.cases-from-spec` Updated wording.\n",
      );
      runFixtureGit(repo, "add", "skills");
      runFixtureGit(repo, "commit", "-q", "-m", "new skills");
      const newCommit = runFixtureGit(repo, "rev-parse", "HEAD");

      plantDecemberEscapes(state);

      const fixedCase = join(
        pack,
        "test-design--decide.cases-from-spec--not-reached",
      );
      writeTrialBatch(
        join(fixedCase, "results"),
        "old",
        { kind: "old", commit: oldCommit },
        1,
        5,
        { costUsd: 0.25 },
      );
      writeTrialBatch(
        join(fixedCase, "results"),
        "new",
        { kind: "new", commit: newCommit },
        5,
        5,
        { costUsd: 0.25 },
      );
      writeTrialBatch(
        join(fixedCase, "results"),
        "no-skill",
        { kind: "no-skill" },
        1,
        5,
        { costUsd: 0.25 },
      );
      writeTrialBatch(
        join(fixedCase, "sibling", "results"),
        "new",
        { kind: "new", commit: newCommit },
        5,
        5,
        { costUsd: 0.25 },
      );

      const greenOnlyCase = join(
        pack,
        "typescript-design--decide.brand--unclear",
      );
      writeTrialBatch(
        join(greenOnlyCase, "results"),
        "new",
        { kind: "new", commit: newCommit },
        5,
        5,
        { costUsd: 0.25 },
      );

      const redundantCase = join(
        pack,
        "node-design--decide.bound-buffers--unclear",
      );
      writeTrialBatch(
        join(redundantCase, "results"),
        "no-skill",
        { kind: "no-skill" },
        5,
        5,
        { costUsd: 0.25 },
      );

      const env = baseEnv(state);
      const args = [
        "trial",
        "report",
        "--from",
        "2026-12-05",
        "--until",
        "2026-12-19",
        "--repo",
        repo,
      ];

      const jsonRun = runCli(cli, [...args, "--json"], { cwd: root, env });
      expect(jsonRun.exitCode).toBe(0);
      expect(jsonRun.stderr).toBe("");
      const result = envelopeResult(jsonRun);
      expect(result.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(result.data).toEqual({
        stateRoot: state,
        repo: realpathSync(repo),
        pack: realpathSync(pack),
        folders: [
          {
            skill: "bun-design",
            folder: join(state, "bun-design", "records"),
            status: "missing",
          },
          {
            skill: "codebase-design",
            folder: join(state, "codebase-design", "records"),
            status: "missing",
          },
          {
            skill: "node-design",
            folder: join(state, "node-design", "records"),
            status: "read",
            records: 1,
            refused: [],
            temps: 0,
          },
          {
            skill: "none",
            folder: join(state, "none", "records"),
            status: "read",
            records: 2,
            refused: [],
            temps: 0,
          },
          {
            skill: "test-design",
            folder: join(state, "test-design", "records"),
            status: "read",
            records: 9,
            refused: [],
            temps: 0,
          },
          {
            skill: "typescript-design",
            folder: join(state, "typescript-design", "records"),
            status: "read",
            records: 4,
            refused: [],
            temps: 0,
          },
        ],
        from: "2026-12-05",
        until: "2026-12-19",
        k: 5,
        totalRuns: 30,
        totalCostUsd: 7.5,
        escapes: 8,
        matchedEscapes: 6,
        gapsBySource: {
          build: 0,
          review: 1,
          fix: 8,
          reviewFixOverlap: 1,
        },
        rulesChanged: ["test-design:decide.cases-from-spec"],
        fixedCases: [
          {
            caseId: "test-design--decide.cases-from-spec--not-reached",
            old: { passed: 1, total: 5 },
            new: { passed: 5, total: 5 },
            sibling: { passed: 5, total: 5 },
          },
        ],
        falseAlarms: [],
        redundantCases: [
          {
            caseId: "node-design--decide.bound-buffers--unclear",
            noSkill: { passed: 5, total: 5 },
            message: "redundant: the model already applies this rule",
          },
        ],
        unprovenCases: [
          {
            caseId: "typescript-design--decide.brand--unclear",
            reason: "insufficient-trials",
            old: { passed: 0, total: 0 },
            new: { passed: 5, total: 5 },
            noSkill: { passed: 0, total: 0 },
            sibling: { passed: 0, total: 0 },
            blockedCases: [],
          },
        ],
        uncheckedPatterns: [],
      });

      const humanRun = runCli(cli, args, { cwd: root, env });
      expect(humanRun.exitCode).toBe(0);
      expect(humanRun.stderr).toBe("");
      expect(humanRun.stdout).not.toContain("%");
      expect(humanRun.stdout).toContain("k=5");
      expect(humanRun.stdout).toContain("30 runs");
      expect(humanRun.stdout).toContain("8 escapes (6 matched)");
      expect(humanRun.stdout).toContain(
        "redundant: the model already applies this rule",
      );

      const sterileSkill = join(
        sterile,
        "skills",
        "engineering",
        "skills-retro",
        "dist",
      );
      mkdirSync(sterileSkill, { recursive: true });
      const sterileCli = join(sterileSkill, "cli.mjs");
      copyFileSync(cli, sterileCli);
      for (const [bucket, name] of [
        ["engineering", "codebase-design"],
        ["engineering", "test-design"],
        ["experimental", "bun-design"],
        ["experimental", "node-design"],
        ["experimental", "typescript-design"],
      ] as const) {
        const dir = join(sterile, "skills", bucket, name);
        mkdirSync(dir, { recursive: true });
        writeFileSync(
          join(dir, "rule-ledger.json"),
          JSON.stringify({ active: [], retired: [] }),
        );
      }
      const sterileRun = runCli(sterileCli, [...args, "--json"], {
        cwd: sterile,
        env,
      });
      expect(sterileRun.exitCode).toBe(0);
      expect(sterileRun.stderr).toBe("");
      expect(envelopeResult(sterileRun).data).toEqual(result.data);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("filters use records at Melbourne midnight on both edges, counts out-of-window results, and resolves symlinked --repo and --pack roots", () => {
    const root = testFolder("retro-trial-window");
    const state = join(root, "state");
    const realRepo = join(root, "real-repo");
    const realPack = join(root, "real-pack");
    const linkRepo = join(root, "link-repo");
    const linkPack = join(root, "link-pack");
    try {
      initFixtureRepo(realRepo);
      writeFileSync(join(realRepo, "README.md"), "repo\n");
      runFixtureGit(realRepo, "add", "README.md");
      runFixtureGit(realRepo, "commit", "-q", "-m", "init");
      const headCommit = runFixtureGit(realRepo, "rev-parse", "HEAD");
      mkdirSync(realPack, { recursive: true });

      const gapRecord = (session: string, time: string) =>
        `${JSON.stringify({
          format: 2,
          kind: "build",
          time,
          session: { kind: "known", id: session },
          repository: { kind: "known", id: "example/ledger" },
          skill: "bun-design",
          mode: "steer",
          taskKind: "feature",
          rulesUsed: ["decide.isolate-env-and-entry"],
          filesOpened: ["SKILL.md"],
          outcome: {
            kind: "gap",
            gap: { kind: "unclear", rule: "decide.isolate-env-and-entry" },
          },
          pushback: "none",
          commits: [shas.build1],
          note: session,
        })}\n`;

      plant(state, "bun-design", {
        "01-before-from.json": gapRecord(
          "before-from",
          "2026-12-04T12:59:59.000Z",
        ),
        "02-at-from.json": gapRecord("at-from", "2026-12-04T13:00:00.000Z"),
        "03-at-until.json": gapRecord("at-until", "2026-12-19T12:59:59.000Z"),
        "04-after-until.json": gapRecord(
          "after-until",
          "2026-12-19T13:00:00.000Z",
        ),
        "05-clean-in-window.json": cleanBuildRecord({
          skill: "bun-design",
          session: "clean",
          commits: [shas.clean1],
          rulesUsed: ["decide.isolate-env-and-entry"],
          time: "2026-12-10T00:00:00.000Z",
        }),
      });

      const caseDir = join(
        realPack,
        "bun-design--decide.isolate-env-and-entry--unclear",
      );
      writeTrialBatch(
        join(caseDir, "results"),
        "old",
        { kind: "old", commit: headCommit },
        4,
        5,
        { time: "2026-12-20T01:00:00.000Z" },
      );

      symlinkSync(realRepo, linkRepo);
      symlinkSync(realPack, linkPack);

      const ran = runCli(
        cli,
        [
          "trial",
          "report",
          "--from",
          "2026-12-05",
          "--until",
          "2026-12-19",
          "--repo",
          linkRepo,
          "--pack",
          linkPack,
          "--json",
        ],
        { cwd: root, env: baseEnv(state) },
      );
      expect(ran.exitCode).toBe(0);
      expect(ran.stderr).toBe("");
      expect(envelopeResult(ran).data).toEqual(
        containing({
          repo: realpathSync(realRepo),
          pack: realpathSync(realPack),
          gapsBySource: containing({ build: 2 }),
          totalRuns: 5,
          falseAlarms: [
            {
              caseId: "bun-design--decide.isolate-env-and-entry--unclear",
              old: { passed: 4, total: 5 },
            },
          ],
        }),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
