import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  entriesIn,
  envelopeOf,
  matching,
  recordsIn,
  runCli,
  switchEnv,
} from "@repo/use-records/testing";

setDefaultTimeout(60_000);

const testDesignCli = join(import.meta.dir, "..", "dist", "cli.mjs");
const typescriptDesignCli = join(
  import.meta.dir,
  "..",
  "..",
  "..",
  "experimental",
  "typescript-design",
  "dist",
  "cli.mjs",
);
const nodeDesignCli = join(
  import.meta.dir,
  "..",
  "..",
  "..",
  "experimental",
  "node-design",
  "dist",
  "cli.mjs",
);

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
  const state = testFolder("switch-state-");
  try {
    return run(state, join(state, "test-design", "records"));
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}

function runJson(
  cli: string,
  args: readonly string[],
  state: string,
  env: Readonly<Record<string, string>> = switchEnv(state),
) {
  const ran = runCli(cli, [...args, "--json"], { cwd: state, env });
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

describe("recording switch through the bundled CLI", () => {
  test("missing switch.json means off and report add skips without creating a records folder", () => {
    inState((state, records) => {
      expect(
        runJson(testDesignCli, ["report", "switch", "status"], state),
      ).toMatchObject({
        exitCode: 0,
        envelope: {
          result: {
            causeCode: "SUCCESS_UNCHANGED",
            data: { state: "off", until: null, reason: "missing" },
          },
        },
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
      expect(entriesIn(state)).toEqual([]);
      expect(recordsIn(records)).toEqual([]);
    });
  });

  test("on, on --until, off and status control whether report add writes a record", () => {
    inState((state, records) => {
      expect(
        runJson(
          testDesignCli,
          ["report", "switch", "on", "--until", "2099-12-19"],
          state,
        ),
      ).toMatchObject({
        exitCode: 0,
        envelope: {
          result: {
            causeCode: "SUCCESS_UNCHANGED",
            data: { state: "on", until: "2099-12-19" },
          },
        },
      });

      expect(
        runJson(testDesignCli, ["report", "switch", "status"], state),
      ).toMatchObject({
        exitCode: 0,
        envelope: {
          result: {
            causeCode: "SUCCESS_UNCHANGED",
            data: { state: "on", until: "2099-12-19", reason: "file" },
          },
        },
      });

      const recorded = runCli(testDesignCli, cleanAddArgs, {
        cwd: state,
        env: switchEnv(state),
      });
      expect({
        exitCode: recorded.exitCode,
        envelope: envelopeOf(recorded),
      }).toMatchObject({
        exitCode: 0,
        envelope: { result: { causeCode: "SUCCESS_UNCHANGED" } },
      });
      expect(recordsIn(records)).toHaveLength(1);

      expect(
        runJson(testDesignCli, ["report", "switch", "off"], state),
      ).toMatchObject({
        exitCode: 0,
        envelope: {
          result: { causeCode: "SUCCESS_UNCHANGED", data: { state: "off" } },
        },
      });

      expect(
        runJson(testDesignCli, ["report", "switch", "status"], state),
      ).toMatchObject({
        exitCode: 0,
        envelope: {
          result: {
            causeCode: "SUCCESS_UNCHANGED",
            data: { state: "off", until: null, reason: "file" },
          },
        },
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
      expect(recordsIn(records)).toHaveLength(1);
    });
  });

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
      expect(entriesIn(state)).toEqual(["switch.json"]);
    });
  });

  test.each([
    [
      "corrupt JSON",
      (state: string) => {
        writeFileSync(join(state, "switch.json"), "{broken");
      },
    ],
    [
      "unsupported format",
      (state: string) => {
        writeFileSync(
          join(state, "switch.json"),
          '{"format":2,"state":"on"}\n',
        );
      },
    ],
    [
      "invalid until date inside switch.json",
      (state: string) => {
        writeFileSync(
          join(state, "switch.json"),
          '{"format":1,"state":"on","until":"2026-02-30"}\n',
        );
      },
    ],
    [
      "directory in place of switch.json",
      (state: string) => {
        mkdirSync(join(state, "switch.json"));
      },
    ],
  ])(
    "unreadable switch.json (%s) means off and writes nothing",
    (_label, plant) => {
      inState((state, records) => {
        plant(state);
        const status = runCli(
          testDesignCli,
          ["report", "switch", "status", "--json"],
          { cwd: state, env: switchEnv(state) },
        );
        expect({
          exitCode: status.exitCode,
          envelope: envelopeOf(status),
        }).toMatchObject({
          exitCode: 0,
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
        expect(entriesIn(state)).toEqual(["switch.json"]);
        expect(recordsIn(records)).toEqual([]);
      });
    },
  );

  test("NATHANVALE_SKILLS_RECORDING=off beats an on file and writes nothing", () => {
    inState((state, records) => {
      runCli(testDesignCli, ["report", "switch", "on", "--json"], {
        cwd: state,
        env: switchEnv(state),
      });
      const envOff = {
        ...switchEnv(state),
        NATHANVALE_SKILLS_RECORDING: "off",
      };
      const status = runCli(
        testDesignCli,
        ["report", "switch", "status", "--json"],
        { cwd: state, env: envOff },
      );
      expect(envelopeOf(status)).toMatchObject({
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          data: { state: "off", until: null, reason: "variable" },
        },
      });

      const skipped = runCli(testDesignCli, cleanAddArgs, {
        cwd: state,
        env: envOff,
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
      expect(entriesIn(state)).toEqual(["switch.json"]);
      expect(recordsIn(records)).toEqual([]);
    });
  });

  test("NATHANVALE_SKILLS_RECORDING=on beats a missing file and writes one record", () => {
    inState((state, records) => {
      const envOn = { ...switchEnv(state), NATHANVALE_SKILLS_RECORDING: "on" };
      const status = runCli(
        testDesignCli,
        ["report", "switch", "status", "--json"],
        { cwd: state, env: envOn },
      );
      expect(envelopeOf(status)).toMatchObject({
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          data: { state: "on", until: null, reason: "variable" },
        },
      });

      const recorded = runCli(testDesignCli, cleanAddArgs, {
        cwd: state,
        env: envOn,
      });
      expect({
        exitCode: recorded.exitCode,
        envelope: envelopeOf(recorded),
      }).toMatchObject({
        exitCode: 0,
        envelope: { result: { causeCode: "SUCCESS_UNCHANGED" } },
      });
      expect(recordsIn(records)).toHaveLength(1);
    });
  });

  test("an invalid NATHANVALE_SKILLS_RECORDING value is treated as unset and noted in status", () => {
    inState((state) => {
      const envInvalid = {
        ...switchEnv(state),
        NATHANVALE_SKILLS_RECORDING: "yes",
      };
      const status = runCli(
        testDesignCli,
        ["report", "switch", "status", "--json"],
        { cwd: state, env: envInvalid },
      );
      expect({
        exitCode: status.exitCode,
        envelope: envelopeOf(status),
      }).toMatchObject({
        exitCode: 0,
        envelope: {
          message: matching(/NATHANVALE_SKILLS_RECORDING=yes/),
          result: {
            causeCode: "SUCCESS_UNCHANGED",
            data: {
              state: "off",
              until: null,
              reason: "missing",
              ignoredVariable: "yes",
            },
          },
        },
      });
    });
  });

  test.each(["not-a-date", "2026-02-30", "2026-02-29", "2020-01-01"])(
    "invalid --until %s is refused with a repair line and writes nothing",
    (badDate) => {
      inState((state) => {
        const ran = runCli(
          testDesignCli,
          ["report", "switch", "on", "--until", badDate, "--json"],
          { cwd: state, env: switchEnv(state) },
        );
        expect({
          exitCode: ran.exitCode,
          envelope: envelopeOf(ran),
        }).toMatchObject({
          exitCode: 3,
          envelope: {
            message: matching(/Repair: /),
            result: {
              causeCode: "DOMAIN_SWITCH_UNTIL_INVALID",
              repairAction: matching(/^Repair: /),
            },
          },
        });
        expect(entriesIn(state)).toEqual([]);
      });
    },
  );
});

describe("recording switch is shared across all design skill CLIs", () => {
  test("turning on through typescript-design is seen by test-design and node-design, while a separate state root stays off", () => {
    inState((sharedState) => {
      inState((otherState) => {
        expect(
          runJson(
            typescriptDesignCli,
            ["report", "switch", "on", "--until", "2099-12-19"],
            sharedState,
          ).exitCode,
        ).toBe(0);

        expect(
          runJson(testDesignCli, ["report", "switch", "status"], sharedState),
        ).toMatchObject({
          exitCode: 0,
          envelope: {
            result: {
              causeCode: "SUCCESS_UNCHANGED",
              data: { state: "on", until: "2099-12-19", reason: "file" },
            },
          },
        });

        expect(
          runJson(nodeDesignCli, ["report", "switch", "status"], sharedState),
        ).toMatchObject({
          exitCode: 0,
          envelope: {
            result: {
              causeCode: "SUCCESS_UNCHANGED",
              data: { state: "on", until: "2099-12-19", reason: "file" },
            },
          },
        });

        expect(
          runJson(testDesignCli, ["report", "switch", "status"], otherState),
        ).toMatchObject({
          exitCode: 0,
          envelope: {
            result: {
              causeCode: "SUCCESS_UNCHANGED",
              data: { state: "off", until: null, reason: "missing" },
            },
          },
        });

        expect(
          runJson(nodeDesignCli, ["report", "switch", "off"], sharedState)
            .exitCode,
        ).toBe(0);

        expect(
          runJson(
            typescriptDesignCli,
            ["report", "switch", "status"],
            sharedState,
          ),
        ).toMatchObject({
          exitCode: 0,
          envelope: {
            result: {
              causeCode: "SUCCESS_UNCHANGED",
              data: { state: "off", until: null, reason: "file" },
            },
          },
        });
      });
    });
  });
});
