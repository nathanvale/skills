import { describe, expect, test } from "bun:test";
import { rmSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { runInProcess } from "agent-cli-kernel";
import { hostFrom, reportCli } from "../src/index.ts";
import { createRecordFiles } from "../src/record-log.ts";
import { entriesIn, matching, recordsIn } from "./support/report-cli.ts";

const definition = {
  skill: "demo-design",
  ledger: { active: ["decide.tag"], retired: [] },
  taskKinds: ["other"],
  files: ["SKILL.md"],
};

const addArgs = [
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
] as const;

function inFolderAsync<T>(run: (folder: string) => Promise<T>): Promise<T> {
  const folder = testFolder("recording-switch-");
  return run(folder).finally(() => {
    rmSync(folder, { recursive: true, force: true });
  });
}

async function invoke(
  folder: string,
  now: Date,
  args: readonly string[],
  extraEnv: Readonly<Record<string, string | undefined>> = {},
  filesOverride?: ReturnType<typeof createRecordFiles>,
) {
  const baseHost = hostFrom(
    { NATHANVALE_SKILLS_STATE_HOME: folder, ...extraEnv },
    folder,
    process.versions.bun,
  );
  const cli = reportCli(definition, {
    ...baseHost,
    now: () => now,
    newId: () => "fixed-id",
    files: filesOverride ?? baseHost.files,
  });
  const run = runInProcess(cli.contract, cli.setup);
  const ran = await run([...args]);
  if (ran.kind !== "envelope")
    throw new Error(`Expected an envelope, got ${ran.kind}.`);
  return ran.envelope;
}

describe("recording switch until-date boundary in Australia/Melbourne", () => {
  const at2359Melbourne = new Date("2026-12-19T12:59:00.000Z");
  const at0000NextDayMelbourne = new Date("2026-12-19T13:00:00.000Z");

  test("23:59 on the until date in Melbourne is still on and records one use", async () => {
    await inFolderAsync(async (folder) => {
      const turnedOn = await invoke(folder, at2359Melbourne, [
        "report",
        "switch",
        "on",
        "--until",
        "2026-12-19",
      ]);
      expect(turnedOn).toMatchObject({
        result: {
          causeCode: "SUCCESS_COMPLETED",
          transactionState: "completed",
          effects: {
            completed: ["switch.write"],
            remaining: [],
            uncertain: [],
            inventoryComplete: true,
          },
          exitCode: 0,
          data: { state: "on", until: "2026-12-19" },
        },
      });

      const status = await invoke(folder, at2359Melbourne, [
        "report",
        "switch",
        "status",
      ]);
      expect(status).toMatchObject({
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          exitCode: 0,
          data: { state: "on", until: "2026-12-19", reason: "file" },
        },
      });

      const added = await invoke(folder, at2359Melbourne, addArgs);
      expect(added).toMatchObject({
        result: {
          causeCode: "SUCCESS_COMPLETED",
          exitCode: 0,
          transactionState: "completed",
        },
      });
      expect(recordsIn(join(folder, "demo-design", "records"))).toHaveLength(1);
    });
  });

  test("00:00 the next day in Melbourne is expired and report add skips with SUCCESS_RECORDING_OFF", async () => {
    await inFolderAsync(async (folder) => {
      await invoke(folder, at2359Melbourne, [
        "report",
        "switch",
        "on",
        "--until",
        "2026-12-19",
      ]);

      const status = await invoke(folder, at0000NextDayMelbourne, [
        "report",
        "switch",
        "status",
      ]);
      expect(status).toMatchObject({
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          exitCode: 0,
          data: { state: "off", until: "2026-12-19", reason: "expired" },
        },
      });

      const added = await invoke(folder, at0000NextDayMelbourne, addArgs);
      expect(added).toMatchObject({
        result: {
          causeCode: "SUCCESS_RECORDING_OFF",
          exitCode: 0,
          data: { outcome: "skipped", cause: "SUCCESS_RECORDING_OFF" },
        },
      });
      expect(entriesIn(folder)).toEqual(["switch-state", "switch.json"]);
      expect(recordsIn(join(folder, "demo-design", "records"))).toEqual([]);
    });
  });

  test("negative control: comparing those same instants in UTC gives the wrong date at 00:00 Melbourne", () => {
    const utcAt2359 = at2359Melbourne.toISOString().slice(0, 10);
    const utcAt0000 = at0000NextDayMelbourne.toISOString().slice(0, 10);
    expect(utcAt2359).toBe("2026-12-19");
    expect(utcAt0000).toBe("2026-12-19");
    expect(utcAt0000 > "2026-12-19").toBe(false);
  });

  test("turning on with --until equal to today in Melbourne succeeds; yesterday in Melbourne is refused", async () => {
    await inFolderAsync(async (folder) => {
      const refused = await invoke(folder, at0000NextDayMelbourne, [
        "report",
        "switch",
        "on",
        "--until",
        "2026-12-19",
      ]);
      expect(refused).toMatchObject({
        result: {
          causeCode: "DOMAIN_SWITCH_UNTIL_INVALID",
          exitCode: 3,
          repairAction: matching(/^Repair: /),
        },
      });
      expect(entriesIn(folder)).toEqual([]);

      const accepted = await invoke(folder, at0000NextDayMelbourne, [
        "report",
        "switch",
        "on",
        "--until",
        "2026-12-20",
      ]);
      expect(accepted).toMatchObject({
        result: {
          causeCode: "SUCCESS_COMPLETED",
          transactionState: "completed",
          effects: {
            completed: ["switch.write"],
            remaining: [],
            uncertain: [],
            inventoryComplete: true,
          },
          exitCode: 0,
          data: { state: "on", until: "2026-12-20" },
        },
      });
    });
  });
});

describe("recording switch refuses the whole class of invalid --until dates", () => {
  const today = new Date("2026-12-05T02:00:00.000Z");

  const nonLeapFeb29s = [2026, 2027, 2029, 2030, 2100].map(
    (year) => `${String(year)}-02-29`,
  );
  const thirtyFirstsInShortMonths = ["04", "06", "09", "11"].map(
    (month) => `2027-${month}-31`,
  );
  const badShapes = [
    "",
    "2026-12-5",
    "2026/12/19",
    "19-12-2026",
    "2026-12-19T00:00:00Z",
    "tomorrow",
    "2026-00-10",
    "2026-13-01",
    "2026-12-00",
    "2026-12-32",
    "2026-02-30",
    "2026-12-04",
    "2025-12-31",
  ];
  const invalidDates = [
    ...badShapes,
    ...nonLeapFeb29s,
    ...thirtyFirstsInShortMonths,
  ];

  test.each(invalidDates)(
    "refuses invalid --until %j and writes nothing",
    async (candidate) => {
      await inFolderAsync(async (folder) => {
        const ran = await invoke(folder, today, [
          "report",
          "switch",
          "on",
          "--until",
          candidate,
        ]);
        expect(ran).toMatchObject({
          result: {
            causeCode: "DOMAIN_SWITCH_UNTIL_INVALID",
            exitCode: 3,
            repairAction: matching(/^Repair: /),
          },
        });
        expect(entriesIn(folder)).toEqual([]);
      });
    },
  );

  test("accepts a real leap-day --until (2028-02-29)", async () => {
    await inFolderAsync(async (folder) => {
      const ran = await invoke(folder, today, [
        "report",
        "switch",
        "on",
        "--until",
        "2028-02-29",
      ]);
      expect(ran).toMatchObject({
        result: {
          causeCode: "SUCCESS_COMPLETED",
          transactionState: "completed",
          effects: {
            completed: ["switch.write"],
            remaining: [],
            uncertain: [],
            inventoryComplete: true,
          },
          exitCode: 0,
          data: { state: "on", until: "2028-02-29" },
        },
      });
    });
  });
});

describe("recording switch environment override and invalid values", () => {
  const now = new Date("2026-12-05T02:00:00.000Z");

  test("an unrecognised NATHANVALE_SKILLS_RECORDING value is treated as unset and reported in status", async () => {
    await inFolderAsync(async (folder) => {
      const status = await invoke(folder, now, ["report", "switch", "status"], {
        NATHANVALE_SKILLS_RECORDING: "maybe",
      });
      expect(status).toMatchObject({
        message: matching(/NATHANVALE_SKILLS_RECORDING/),
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          exitCode: 0,
          data: {
            state: "off",
            until: null,
            reason: "missing",
            ignoredVariable: "maybe",
          },
        },
      });

      writeFileSync(
        join(folder, "switch.json"),
        '{"format":1,"state":"on","until":null}\n',
      );
      const statusWithFile = await invoke(
        folder,
        now,
        ["report", "switch", "status"],
        { NATHANVALE_SKILLS_RECORDING: "maybe" },
      );
      expect(statusWithFile).toMatchObject({
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          exitCode: 0,
          data: {
            state: "on",
            until: null,
            reason: "file",
            ignoredVariable: "maybe",
          },
        },
      });
    });
  });

  test("switch on with NATHANVALE_SKILLS_RECORDING=off notes that the variable keeps recording off", async () => {
    await inFolderAsync(async (folder) => {
      const turnedOn = await invoke(
        folder,
        now,
        ["report", "switch", "on", "--until", "2026-12-19"],
        { NATHANVALE_SKILLS_RECORDING: "off" },
      );
      expect(turnedOn).toMatchObject({
        message:
          "Recording switch is on until 2026-12-19 (Australia/Melbourne). Note: NATHANVALE_SKILLS_RECORDING=off is set and keeps recording off.",
        result: {
          causeCode: "SUCCESS_COMPLETED",
          transactionState: "completed",
          effects: {
            completed: ["switch.write"],
            remaining: [],
            uncertain: [],
            inventoryComplete: true,
          },
          exitCode: 0,
          data: { state: "on", until: "2026-12-19" },
        },
      });
    });
  });
});

describe("recording switch durability-warning path reports completed transaction", () => {
  const now = new Date("2026-12-05T02:00:00.000Z");

  test("directory fsync failure after switch rename still reports SUCCESS_COMPLETED with switch.write in effects", async () => {
    await inFolderAsync(async (folder) => {
      const files = createRecordFiles(writeSync, () => {
        const error = new Error("sync failed");
        Reflect.set(error, "code", "EIO");
        throw error;
      });

      const onResult = await invoke(
        folder,
        now,
        ["report", "switch", "on"],
        {},
        files,
      );
      expect(onResult).toMatchObject({
        message:
          "Recording switch is on. Warning: Directory sync failed (EIO); durability was not confirmed.",
        result: {
          causeCode: "SUCCESS_COMPLETED",
          transactionState: "completed",
          effects: {
            completed: ["switch.write"],
            remaining: [],
            uncertain: [],
            inventoryComplete: true,
          },
          exitCode: 0,
          data: {
            state: "on",
            until: null,
            warning:
              "Directory sync failed (EIO); durability was not confirmed.",
          },
        },
      });

      const offResult = await invoke(
        folder,
        now,
        ["report", "switch", "off"],
        {},
        files,
      );
      expect(offResult).toMatchObject({
        message:
          "Recording switch is off. Warning: Directory sync failed (EIO); durability was not confirmed.",
        result: {
          causeCode: "SUCCESS_COMPLETED",
          transactionState: "completed",
          effects: {
            completed: ["switch.write"],
            remaining: [],
            uncertain: [],
            inventoryComplete: true,
          },
          exitCode: 0,
          data: {
            state: "off",
            warning:
              "Directory sync failed (EIO); durability was not confirmed.",
          },
        },
      });
    });
  });
});
