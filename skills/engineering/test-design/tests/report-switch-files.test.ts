import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  entriesIn,
  envelopeOf,
  folderMode,
  matching,
  recordsIn,
  runCli,
  switchEnv,
} from "@repo/use-records/testing";

setDefaultTimeout(60_000);

const testDesignCli = join(import.meta.dir, "..", "dist", "cli.mjs");

const cleanAddArgs = [
  "report",
  "add",
  "--mode",
  "steer",
  "--task-kind",
  "other",
  "--outcome",
  "clean",
  "--pushback",
  "none",
  "--json",
] as const;

function inState<T>(run: (state: string, records: string) => T): T {
  const state = testFolder("switch-files-");
  try {
    return run(state, join(state, "test-design", "records"));
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}

describe("recording switch file safety and override messages", () => {
  test("switch off writes no records folder at all", () => {
    inState((state) => {
      runCli(testDesignCli, ["report", "switch", "off", "--json"], {
        cwd: state,
        env: switchEnv(state),
      });
      const skipped = runCli(testDesignCli, cleanAddArgs, {
        cwd: state,
        env: switchEnv(state),
      });
      expect({
        exitCode: skipped.exitCode,
        envelope: envelopeOf(skipped),
      }).toMatchObject({
        exitCode: 0,
        envelope: {
          result: {
            causeCode: "RECORDING_OFF",
            data: { outcome: "skipped", cause: "RECORDING_OFF" },
          },
        },
      });
      expect(entriesIn(state)).toEqual(["switch-state", "switch.json"]);
    });
  });

  test("FIFO named switch.json does not block and is treated as unreadable", () => {
    inState((state, records) => {
      const fifoPath = join(state, "switch.json");
      const made = Bun.spawnSync(["mkfifo", fifoPath], {
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(made.exitCode).toBe(0);

      const status = runCli(
        testDesignCli,
        ["report", "switch", "status", "--json"],
        { cwd: state, env: switchEnv(state), timeout: 2_000 },
      );
      expect({
        exitCode: status.exitCode,
        signal: status.signal,
        envelope: envelopeOf(status),
      }).toMatchObject({
        exitCode: 0,
        signal: null,
        envelope: {
          result: {
            causeCode: "SUCCESS_UNCHANGED",
            data: { state: "off", until: null, reason: "unreadable" },
          },
        },
      });

      const skipped = runCli(testDesignCli, cleanAddArgs, {
        cwd: state,
        env: switchEnv(state),
        timeout: 2_000,
      });
      expect({
        exitCode: skipped.exitCode,
        signal: skipped.signal,
        envelope: envelopeOf(skipped),
      }).toMatchObject({
        exitCode: 0,
        signal: null,
        envelope: {
          result: {
            causeCode: "RECORDING_OFF",
            data: { outcome: "skipped", cause: "RECORDING_OFF" },
          },
        },
      });
      expect(recordsIn(records)).toEqual([]);
    });
  });

  test("pre-existing state root keeps its 0750 mode while a created state root gets 0700", () => {
    inState((parent) => {
      const existingRoot = join(parent, "existing-root");
      mkdirSync(existingRoot, { mode: 0o750 });
      chmodSync(existingRoot, 0o750);
      expect(folderMode(existingRoot)).toBe(0o750);

      const onExisting = runCli(
        testDesignCli,
        ["report", "switch", "on", "--json"],
        { cwd: existingRoot, env: switchEnv(existingRoot) },
      );
      expect(onExisting.exitCode).toBe(0);
      expect(folderMode(existingRoot)).toBe(0o750);
      expect(statSync(join(existingRoot, "switch.json")).mode & 0o777).toBe(
        0o600,
      );

      const freshRoot = join(parent, "fresh-root");
      const onFresh = runCli(
        testDesignCli,
        ["report", "switch", "on", "--json"],
        { cwd: parent, env: switchEnv(freshRoot) },
      );
      expect(onFresh.exitCode).toBe(0);
      expect(folderMode(freshRoot)).toBe(0o700);
      expect(statSync(join(freshRoot, "switch.json")).mode & 0o777).toBe(0o600);
    });
  });

  test("switch on with NATHANVALE_SKILLS_RECORDING=off warns that the variable keeps recording off", () => {
    inState((state) => {
      const envOff = {
        ...switchEnv(state),
        NATHANVALE_SKILLS_RECORDING: "off",
      };
      const ran = runCli(testDesignCli, ["report", "switch", "on", "--json"], {
        cwd: state,
        env: envOff,
      });
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: 0,
        envelope: {
          message: matching(
            /NATHANVALE_SKILLS_RECORDING=off.*keeps recording off/,
          ),
          result: {
            causeCode: "SUCCESS_COMPLETED",
            transactionState: "completed",
            effects: {
              completed: ["switch.write"],
              remaining: [],
              uncertain: [],
              inventoryComplete: true,
            },
            data: { state: "on", until: null },
          },
        },
      });
    });
  });
});
