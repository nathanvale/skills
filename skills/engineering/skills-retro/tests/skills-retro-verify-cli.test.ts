import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { testFolder } from "@repo/test-support";
import { baseEnv, runCli } from "@repo/use-records/testing";
import { envelopeResult } from "./support/trial-fixture.ts";

setDefaultTimeout(60_000);

const repoRoot = resolve(import.meta.dir, "..", "..", "..", "..");
const verifyScript = join(
  repoRoot,
  "node_modules",
  "agent-cli-kernel",
  "skills",
  "verify-cli",
  "verify.ts",
);
const cli = join(
  repoRoot,
  "skills",
  "engineering",
  "skills-retro",
  "dist",
  "cli.mjs",
);

describe("skills-retro verify-cli", () => {
  test("passes verify-cli ready and sweep on the bundled CLI", () => {
    const root = testFolder("retro-verify-cli");
    const state = join(root, "state");
    try {
      mkdirSync(state, { recursive: true });
      const env = baseEnv(state);

      const readyRun = runCli(verifyScript, ["ready", cli, "--json"], {
        cwd: repoRoot,
        env,
      });
      expect(readyRun.exitCode).toBe(0);
      expect(readyRun.stderr).toBe("");
      const ready = envelopeResult(readyRun);
      expect(ready.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(String(ready.message)).toContain("8 readiness checks passed");
      const readyCommands: unknown =
        typeof ready.data === "object" && ready.data !== null
          ? Reflect.get(ready.data, "commands")
          : null;
      expect(Array.isArray(readyCommands)).toBe(true);
      expect(
        Array.isArray(readyCommands) &&
          readyCommands.some(
            (item) =>
              typeof item === "object" &&
              item !== null &&
              Reflect.get(item, "commandIdentity") ===
                "skills-retro.trial.report",
          ),
      ).toBe(true);

      const sweepRun = runCli(verifyScript, ["sweep", cli, "--json"], {
        cwd: repoRoot,
        env,
      });
      expect(sweepRun.exitCode).toBe(0);
      expect(sweepRun.stderr).toBe("");
      const sweep = envelopeResult(sweepRun);
      expect(sweep.causeCode).toBe("SUCCESS_UNCHANGED");
      const sweepChecks: unknown =
        typeof sweep.data === "object" && sweep.data !== null
          ? Reflect.get(sweep.data, "checks")
          : null;
      expect(typeof sweepChecks).toBe("number");
      expect(Number(sweepChecks)).toBeGreaterThan(0);

      const brokenCli = join(root, "broken-cli.mjs");
      writeFileSync(brokenCli, "process.exit(1);\n");
      const brokenReady = runCli(verifyScript, ["ready", brokenCli, "--json"], {
        cwd: repoRoot,
        env,
      });
      expect(brokenReady.exitCode).toBe(3);
      expect(envelopeResult(brokenReady).causeCode).toBe(
        "DOMAIN_VERIFY_TARGET_START",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
