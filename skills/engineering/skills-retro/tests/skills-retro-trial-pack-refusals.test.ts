import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { baseEnv, runCli } from "@repo/use-records/testing";
import {
  envelopeResult,
  initFixtureRepo,
  runFixtureGit,
  writeTrialBatch,
  writeTrialFile,
} from "./support/trial-fixture.ts";

setDefaultTimeout(60_000);

const skillFolder = join(import.meta.dir, "..");
const cli = join(skillFolder, "dist", "cli.mjs");

describe("skills-retro trial report pack and commit refusals", () => {
  test("refuses unreadable case identity and non-regular or non-.json entries under results/ instead of skipping them", () => {
    const root = testFolder("retro-trial-p1-1");
    const state = join(root, "state");
    const repo = join(root, "repo");
    try {
      mkdirSync(state, { recursive: true });
      initFixtureRepo(repo);
      writeFileSync(join(repo, "README.md"), "hello\n");
      runFixtureGit(repo, "add", "README.md");
      runFixtureGit(repo, "commit", "-q", "-m", "c1");
      const commit1 = runFixtureGit(repo, "rev-parse", "HEAD");
      const env = baseEnv(state);
      const runOpts = { cwd: root, env };
      const runPack = (packDir: string) =>
        runCli(
          cli,
          [
            "trial",
            "report",
            "--from",
            "2026-12-05",
            "--until",
            "2026-12-19",
            "--repo",
            repo,
            "--pack",
            packDir,
            "--json",
          ],
          runOpts,
        );

      const reproPack = join(root, "pack-repro");
      const draftCase = join(reproPack, "draft-case");
      writeTrialFile(join(draftCase, "results"), "01.json", {
        arm: { kind: "old", commit: commit1 },
        passed: false,
      });
      writeTrialFile(join(draftCase, "results"), "02.json", {
        arm: { kind: "old", commit: commit1 },
        passed: false,
      });
      const validCaseId = "bun-design--decide.isolate-env-and-entry--unclear";
      const validResults = join(reproPack, validCaseId, "results");
      mkdirSync(validResults, { recursive: true });
      writeFileSync(join(validResults, "notes.txt"), "note\n");
      writeFileSync(join(validResults, "trial.JSON"), "{}\n");

      const reproRun = runPack(reproPack);
      expect(reproRun.exitCode).toBe(3);
      const reproResult = envelopeResult(reproRun);
      expect(reproResult.causeCode).toBe("DOMAIN_TRIAL_RESULTS_REFUSED");
      expect(reproResult.message).toContain("draft-case");
      expect(reproResult.message).toContain("notes.txt");
      expect(reproResult.message).toContain("trial.JSON");

      const badIdentityPack = join(root, "pack-bad-identity");
      writeTrialFile(
        join(badIdentityPack, "draft-case", "results"),
        "01.json",
        {
          arm: { kind: "old", commit: commit1 },
          passed: false,
        },
      );
      const badIdentityRun = runPack(badIdentityPack);
      expect(badIdentityRun.exitCode).toBe(3);
      expect(envelopeResult(badIdentityRun).causeCode).toBe(
        "DOMAIN_TRIAL_RESULTS_REFUSED",
      );
      expect(envelopeResult(badIdentityRun).message).toContain("draft-case");

      const unexpectedEntries = [
        { label: "txt", name: "notes.txt", kind: "file" },
        { label: "uppercase", name: "trial.JSON", kind: "file" },
        { label: "dotfile", name: ".hidden.json", kind: "file" },
        { label: "temp", name: "01.json.tmp", kind: "file" },
        { label: "subdir", name: "nested", kind: "dir" },
        { label: "json-subdir", name: "nested.json", kind: "dir" },
      ] as const;

      for (const entry of unexpectedEntries) {
        const entryPack = join(root, `pack-entry-${entry.label}`);
        const entryResults = join(entryPack, validCaseId, "results");
        mkdirSync(entryResults, { recursive: true });
        if (entry.kind === "dir") {
          mkdirSync(join(entryResults, entry.name), { recursive: true });
        } else {
          writeFileSync(join(entryResults, entry.name), "unexpected\n");
        }
        const ran = runPack(entryPack);
        expect(ran.exitCode).toBe(3);
        const result = envelopeResult(ran);
        expect(result.causeCode).toBe("DOMAIN_TRIAL_RESULTS_REFUSED");
        expect(result.message).toContain(entry.name);
      }

      const siblingEntryPack = join(root, "pack-sibling-entry");
      const siblingResults = join(
        siblingEntryPack,
        validCaseId,
        "sibling",
        "results",
      );
      mkdirSync(siblingResults, { recursive: true });
      writeFileSync(join(siblingResults, "notes.txt"), "note\n");
      const siblingRan = runPack(siblingEntryPack);
      expect(siblingRan.exitCode).toBe(3);
      expect(envelopeResult(siblingRan).causeCode).toBe(
        "DOMAIN_TRIAL_RESULTS_REFUSED",
      );
      expect(envelopeResult(siblingRan).message).toContain(
        "sibling/results/notes.txt",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("refuses symlinked case, sibling, results, and sibling/results folders", () => {
    const root = testFolder("retro-trial-symlink-folders");
    const state = join(root, "state");
    const repo = join(root, "repo");
    const realTarget = join(root, "outside-target");
    try {
      mkdirSync(state, { recursive: true });
      mkdirSync(realTarget, { recursive: true });
      initFixtureRepo(repo);
      writeFileSync(join(repo, "README.md"), "hello\n");
      runFixtureGit(repo, "add", "README.md");
      runFixtureGit(repo, "commit", "-q", "-m", "c1");
      const env = baseEnv(state);
      const runOpts = { cwd: root, env };
      const validCaseId = "bun-design--decide.isolate-env-and-entry--unclear";
      const runPack = (packDir: string) =>
        runCli(
          cli,
          [
            "trial",
            "report",
            "--from",
            "2026-12-05",
            "--until",
            "2026-12-19",
            "--repo",
            repo,
            "--pack",
            packDir,
            "--json",
          ],
          runOpts,
        );

      const caseLinkPack = join(root, "pack-case-link");
      mkdirSync(caseLinkPack, { recursive: true });
      symlinkSync(realTarget, join(caseLinkPack, validCaseId));
      const caseLinkRun = runPack(caseLinkPack);
      expect(caseLinkRun.exitCode).toBe(3);
      expect(envelopeResult(caseLinkRun).causeCode).toBe(
        "DOMAIN_TRIAL_RESULTS_REFUSED",
      );
      expect(envelopeResult(caseLinkRun).message).toContain(validCaseId);

      const resultsLinkPack = join(root, "pack-results-link");
      mkdirSync(join(resultsLinkPack, validCaseId), { recursive: true });
      symlinkSync(realTarget, join(resultsLinkPack, validCaseId, "results"));
      const resultsLinkRun = runPack(resultsLinkPack);
      expect(resultsLinkRun.exitCode).toBe(3);
      expect(envelopeResult(resultsLinkRun).causeCode).toBe(
        "DOMAIN_TRIAL_RESULTS_REFUSED",
      );
      expect(envelopeResult(resultsLinkRun).message).toContain("results");

      const siblingLinkPack = join(root, "pack-sibling-link");
      mkdirSync(join(siblingLinkPack, validCaseId), { recursive: true });
      symlinkSync(realTarget, join(siblingLinkPack, validCaseId, "sibling"));
      const siblingLinkRun = runPack(siblingLinkPack);
      expect(siblingLinkRun.exitCode).toBe(3);
      expect(envelopeResult(siblingLinkRun).causeCode).toBe(
        "DOMAIN_TRIAL_RESULTS_REFUSED",
      );
      expect(envelopeResult(siblingLinkRun).message).toContain("sibling");

      const siblingResultsLinkPack = join(root, "pack-sibling-results-link");
      mkdirSync(join(siblingResultsLinkPack, validCaseId, "sibling"), {
        recursive: true,
      });
      symlinkSync(
        realTarget,
        join(siblingResultsLinkPack, validCaseId, "sibling", "results"),
      );
      const siblingResultsLinkRun = runPack(siblingResultsLinkPack);
      expect(siblingResultsLinkRun.exitCode).toBe(3);
      expect(envelopeResult(siblingResultsLinkRun).causeCode).toBe(
        "DOMAIN_TRIAL_RESULTS_REFUSED",
      );
      expect(envelopeResult(siblingResultsLinkRun).message).toContain(
        "sibling/results",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("refuses a missing commit even when a case has only an old arm, only a new arm, or only a sibling arm", () => {
    const root = testFolder("retro-trial-p1-2");
    const state = join(root, "state");
    const repo = join(root, "repo");
    const missingSha = "dead00000000000000000000000000000000beef";
    const validCaseId = "bun-design--decide.isolate-env-and-entry--unclear";
    try {
      mkdirSync(state, { recursive: true });
      initFixtureRepo(repo);
      writeFileSync(join(repo, "README.md"), "hello\n");
      runFixtureGit(repo, "add", "README.md");
      runFixtureGit(repo, "commit", "-q", "-m", "c1");
      const existingSha = runFixtureGit(repo, "rev-parse", "HEAD");
      const env = baseEnv(state);
      const runPack = (packDir: string) =>
        runCli(
          cli,
          [
            "trial",
            "report",
            "--from",
            "2026-12-05",
            "--until",
            "2026-12-19",
            "--repo",
            repo,
            "--pack",
            packDir,
            "--json",
          ],
          { cwd: root, env },
        );

      const oldOnlyPack = join(root, "pack-old-only-missing");
      writeTrialBatch(
        join(oldOnlyPack, validCaseId, "results"),
        "old",
        { kind: "old", commit: missingSha },
        4,
        5,
      );
      const oldOnlyRun = runPack(oldOnlyPack);
      expect(oldOnlyRun.exitCode).toBe(3);
      expect(envelopeResult(oldOnlyRun).causeCode).toBe(
        "DOMAIN_TRIAL_COMMIT_MISSING",
      );
      expect(envelopeResult(oldOnlyRun).message).toContain(missingSha);

      const newOnlyPack = join(root, "pack-new-only-missing");
      writeTrialBatch(
        join(newOnlyPack, validCaseId, "results"),
        "new",
        { kind: "new", commit: missingSha },
        5,
        5,
      );
      const newOnlyRun = runPack(newOnlyPack);
      expect(newOnlyRun.exitCode).toBe(3);
      expect(envelopeResult(newOnlyRun).causeCode).toBe(
        "DOMAIN_TRIAL_COMMIT_MISSING",
      );
      expect(envelopeResult(newOnlyRun).message).toContain(missingSha);

      const siblingOnlyPack = join(root, "pack-sibling-missing");
      writeTrialFile(
        join(siblingOnlyPack, validCaseId, "results"),
        "old-0.json",
        {
          arm: { kind: "old", commit: existingSha },
          passed: false,
        },
      );
      writeTrialFile(
        join(siblingOnlyPack, validCaseId, "results"),
        "new-0.json",
        {
          arm: { kind: "new", commit: existingSha },
          passed: true,
        },
      );
      writeTrialFile(
        join(siblingOnlyPack, validCaseId, "sibling", "results"),
        "new-0.json",
        {
          arm: { kind: "new", commit: missingSha },
          passed: true,
        },
      );
      const siblingRun = runPack(siblingOnlyPack);
      expect(siblingRun.exitCode).toBe(3);
      expect(envelopeResult(siblingRun).causeCode).toBe(
        "DOMAIN_TRIAL_COMMIT_MISSING",
      );
      expect(envelopeResult(siblingRun).message).toContain(missingSha);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("refuses non-new sibling trials (old or no-skill) naming the file, and judges the same pack without the extra file", () => {
    const root = testFolder("retro-trial-sibling-arm");
    const state = join(root, "state");
    const repo = join(root, "repo");
    const pack = join(root, "pack");
    const validCaseId = "bun-design--decide.isolate-env-and-entry--unclear";
    try {
      mkdirSync(state, { recursive: true });
      initFixtureRepo(repo);
      writeFileSync(join(repo, "README.md"), "hello\n");
      runFixtureGit(repo, "add", "README.md");
      runFixtureGit(repo, "commit", "-q", "-m", "c1");
      const commitOld = runFixtureGit(repo, "rev-parse", "HEAD");
      writeFileSync(join(repo, "README.md"), "hello 2\n");
      runFixtureGit(repo, "add", "README.md");
      runFixtureGit(repo, "commit", "-q", "-m", "c2");
      const commitNew = runFixtureGit(repo, "rev-parse", "HEAD");

      const caseDir = join(pack, validCaseId);
      writeTrialBatch(
        join(caseDir, "results"),
        "old",
        { kind: "old", commit: commitOld },
        0,
        5,
      );
      writeTrialBatch(
        join(caseDir, "results"),
        "new",
        { kind: "new", commit: commitNew },
        5,
        5,
      );
      writeTrialBatch(
        join(caseDir, "results"),
        "no-skill",
        { kind: "no-skill" },
        0,
        5,
      );
      writeTrialBatch(
        join(caseDir, "sibling", "results"),
        "new",
        { kind: "new", commit: commitNew },
        5,
        5,
      );

      const env = baseEnv(state);
      const runReport = () =>
        runCli(
          cli,
          [
            "trial",
            "report",
            "--from",
            "2026-12-05",
            "--until",
            "2026-12-19",
            "--repo",
            repo,
            "--pack",
            pack,
            "--json",
          ],
          { cwd: root, env },
        );

      const extraOldFile = join(caseDir, "sibling", "results", "old-0.json");
      writeTrialFile(join(caseDir, "sibling", "results"), "old-0.json", {
        arm: { kind: "old", commit: commitOld },
        passed: false,
      });
      const withOld = runReport();
      expect(withOld.exitCode).toBe(3);
      expect(envelopeResult(withOld).causeCode).toBe(
        "DOMAIN_TRIAL_RESULTS_REFUSED",
      );
      expect(envelopeResult(withOld).message).toContain(
        "sibling/results/old-0.json",
      );
      rmSync(extraOldFile);

      const extraNoSkillFile = join(
        caseDir,
        "sibling",
        "results",
        "no-skill-0.json",
      );
      writeTrialFile(join(caseDir, "sibling", "results"), "no-skill-0.json", {
        arm: { kind: "no-skill" },
        passed: false,
      });
      const withNoSkill = runReport();
      expect(withNoSkill.exitCode).toBe(3);
      expect(envelopeResult(withNoSkill).causeCode).toBe(
        "DOMAIN_TRIAL_RESULTS_REFUSED",
      );
      expect(envelopeResult(withNoSkill).message).toContain(
        "sibling/results/no-skill-0.json",
      );
      rmSync(extraNoSkillFile);

      const clean = runReport();
      expect(clean.exitCode).toBe(0);
      expect(envelopeResult(clean).causeCode).toBe("SUCCESS_UNCHANGED");
      expect(envelopeResult(clean).data).toMatchObject({
        totalRuns: 20,
        fixedCases: [{ caseId: validCaseId }],
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
