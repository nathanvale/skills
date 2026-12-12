import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { runInProcess } from "agent-cli-kernel";
import { hostFrom, reportCli } from "../src/index.ts";
import {
  createRecordFiles,
  nodeRecordFiles,
  recordLog,
} from "../src/record-log.ts";

type Sample = { readonly note: string };

function parseSample(text: string) {
  try {
    const parsed: unknown = JSON.parse(text);
    const note: unknown =
      typeof parsed === "object" && parsed !== null
        ? Reflect.get(parsed, "note")
        : undefined;
    return typeof note === "string"
      ? ({ ok: true, value: { note } } as const)
      : ({ ok: false, problem: "unparseable" } as const);
  } catch {
    return { ok: false, problem: "unparseable" } as const;
  }
}

function inFolder<T>(run: (folder: string) => T): T {
  const folder = testFolder("record-log-");
  try {
    return run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function inFolderAsync<T>(
  run: (folder: string) => Promise<T>,
): Promise<T> {
  const folder = testFolder("record-log-");
  try {
    return await run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe("recordLog writeNew handles short writes before rename", () => {
  test("short writes that advance a few bytes at a time still write the full UTF-8 record", () => {
    inFolder((folder) => {
      const root = join(folder, "records");
      const files = createRecordFiles((descriptor, bytes, offset, length) =>
        writeSync(descriptor, bytes, offset, Math.min(length, 3)),
      );
      const log = recordLog<Sample>({
        root,
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 1024,
        files,
      });
      const note = "café, naïve résumé";
      expect(log.append({ note }, "short-ok")).toMatchObject({
        kind: "appended",
      });
      expect(log.list()).toEqual({
        kind: "listed",
        folder: root,
        records: [{ name: "short-ok.json", record: { note } }],
        refused: [],
        temps: 0,
      });
    });
  });

  test("a short write that stalls at zero bytes fails before rename and publishes no record", () => {
    inFolder((folder) => {
      const root = join(folder, "records");
      let calls = 0;
      const files = createRecordFiles((descriptor, bytes, offset, length) => {
        calls += 1;
        return calls === 1
          ? writeSync(descriptor, bytes, offset, Math.min(length, 4))
          : 0;
      });
      const log = recordLog<Sample>({
        root,
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 1024,
        files,
      });
      expect(log.append({ note: "truncated" }, "short-fail")).toMatchObject({
        kind: "failed",
      });
      expect(log.list()).toEqual({
        kind: "listed",
        folder: root,
        records: [],
        refused: [],
        temps: 1,
      });
    });
  });
});

describe("recordLog fsyncs the records directory and created ancestors after rename", () => {
  test("first append syncs records directory then newly created ancestors parent after child, after rename", () => {
    inFolder((folder) => {
      const root = join(folder, "skill", "records");
      const events: string[] = [];
      const base = createRecordFiles(writeSync, (dir) => {
        events.push(`sync:${dir}`);
      });
      const files = {
        ...base,
        rename: (from: string, to: string) => {
          events.push("rename");
          base.rename(from, to);
        },
      };
      const log = recordLog<Sample>({
        root,
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 1024,
        files,
      });
      expect(log.append({ note: "first" }, "a")).toMatchObject({
        kind: "appended",
      });
      expect(events).toEqual([
        "rename",
        `sync:${root}`,
        `sync:${join(folder, "skill")}`,
        `sync:${folder}`,
      ]);
      events.length = 0;
      expect(log.append({ note: "second" }, "b")).toMatchObject({
        kind: "appended",
      });
      expect(events).toEqual(["rename", `sync:${root}`]);
    });
  });

  test("directory fsync failure after rename returns appended-unconfirmed and keeps the published record", () => {
    inFolder((folder) => {
      const root = join(folder, "records");
      const files = createRecordFiles(writeSync, () => {
        const error = new Error("sync failed");
        Reflect.set(error, "code", "EIO");
        throw error;
      });
      const log = recordLog<Sample>({
        root,
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 1024,
        files,
      });
      expect(log.append({ note: "unsynced" }, "fail")).toEqual({
        kind: "appended-unconfirmed",
        path: join(root, "fail.json"),
        detail: "EIO",
      });
      expect(log.list()).toEqual({
        kind: "listed",
        folder: root,
        records: [{ name: "fail.json", record: { note: "unsynced" } }],
        refused: [],
        temps: 0,
      });
    });
  });

  test("created ancestor fsync failure after rename returns appended-unconfirmed and keeps the published record", () => {
    inFolder((folder) => {
      const root = join(folder, "skill", "records");
      const files = createRecordFiles(writeSync, (dir) => {
        if (dir === join(folder, "skill")) {
          const error = new Error("ancestor sync failed");
          Reflect.set(error, "code", "EROFS");
          throw error;
        }
      });
      const log = recordLog<Sample>({
        root,
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 1024,
        files,
      });
      expect(log.append({ note: "ancestor-unsynced" }, "anc")).toEqual({
        kind: "appended-unconfirmed",
        path: join(root, "anc.json"),
        detail: "EROFS",
      });
      expect(log.list()).toEqual({
        kind: "listed",
        folder: root,
        records: [{ name: "anc.json", record: { note: "ancestor-unsynced" } }],
        refused: [],
        temps: 0,
      });
    });
  });

  test("rename failure before publish stays failed and publishes no record", () => {
    inFolder((folder) => {
      const root = join(folder, "records");
      const base = createRecordFiles();
      const files = {
        ...base,
        rename: () => {
          const error = new Error("rename failed");
          Reflect.set(error, "code", "EACCES");
          throw error;
        },
      };
      const log = recordLog<Sample>({
        root,
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 1024,
        files,
      });
      expect(log.append({ note: "unrenamed" }, "blocked")).toEqual({
        kind: "failed",
        detail: "EACCES",
      });
      expect(log.list()).toEqual({
        kind: "listed",
        folder: root,
        records: [],
        refused: [],
        temps: 1,
      });
    });
  });

  test("nodeRecordFiles appends through real directory fsync on a new nested folder", () => {
    inFolder((folder) => {
      const root = join(folder, "nested", "records");
      const log = recordLog<Sample>({
        root,
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 1024,
        files: nodeRecordFiles,
      });
      expect(log.append({ note: "real-sync" }, "real")).toMatchObject({
        kind: "appended",
      });
      expect(log.list()).toEqual({
        kind: "listed",
        folder: root,
        records: [{ name: "real.json", record: { note: "real-sync" } }],
        refused: [],
        temps: 0,
      });
    });
  });

  test("recordLog append tightens a pre-existing 0755 records folder to 0700", () => {
    inFolder((folder) => {
      const root = join(folder, "nested", "records");
      mkdirSync(root, { recursive: true, mode: 0o755 });
      chmodSync(root, 0o755);
      expect(statSync(root).mode & 0o777).toBe(0o755);
      const log = recordLog<Sample>({
        root,
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 1024,
        files: nodeRecordFiles,
      });
      expect(log.append({ note: "private" }, "priv")).toMatchObject({
        kind: "appended",
      });
      expect(statSync(root).mode & 0o777).toBe(0o700);
    });
  });

  test("recordLog list does not block on a FIFO entry and counts it as unparseable", () => {
    inFolder((folder) => {
      const root = join(folder, "records");
      const log = recordLog<Sample>({
        root,
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 1024,
        files: nodeRecordFiles,
      });
      expect(log.append({ note: "good" }, "a")).toMatchObject({
        kind: "appended",
      });
      const fifoPath = join(root, "b.json");
      const made = Bun.spawnSync(["mkfifo", fifoPath], {
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(made.exitCode).toBe(0);
      expect(log.list()).toEqual({
        kind: "listed",
        folder: root,
        records: [{ name: "a.json", record: { note: "good" } }],
        refused: [{ name: "b.json", problem: "unparseable" }],
        temps: 0,
      });
    });
  });
});

describe("report add distinguishes post-rename sync failure from pre-rename failure", () => {
  const definition = {
    skill: "demo-design",
    ledger: { active: ["decide.tag"], retired: [] },
    taskKinds: ["other"],
    files: ["SKILL.md"],
  };

  const reportArgs = [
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

  test("post-rename directory sync failure reports the record as written with a warning, not a refusal", async () => {
    await inFolderAsync(async (folder) => {
      const files = createRecordFiles(writeSync, () => {
        const error = new Error("sync failed");
        Reflect.set(error, "code", "EIO");
        throw error;
      });
      const cli = reportCli(definition, {
        ...hostFrom(
          {
            NATHANVALE_SKILLS_STATE_HOME: folder,
            NATHANVALE_SKILLS_RECORDING: "on",
          },
          folder,
          process.versions.bun,
        ),
        now: () => new Date("2026-12-03T09:33:00.000Z"),
        newId: () => "sync-warn-id",
        files,
      });
      const run = runInProcess(cli.contract, cli.setup);
      const ran = await run([...reportArgs]);
      if (ran.kind !== "envelope")
        throw new Error(`Expected an envelope, got ${ran.kind}.`);
      const expectedPath = join(
        folder,
        "demo-design",
        "records",
        "2026-12-03T09-33-00-000Z-sync-warn-id.json",
      );
      expect(ran.envelope).toMatchObject({
        message: `Recorded this demo-design use in ${expectedPath}. Warning: Directory sync failed (EIO); durability was not confirmed. Do not retry report add.`,
        result: {
          causeCode: "SUCCESS_COMPLETED",
          exitCode: 0,
          outcome: "success",
          transactionState: "completed",
          data: {
            path: expectedPath,
            warning:
              "Directory sync failed (EIO); durability was not confirmed. Do not retry report add.",
          },
        },
      });
      expect(ran.envelope.message).not.toContain("no record was added");
      const listed = recordLog<Sample>({
        root: join(folder, "demo-design", "records"),
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 4096,
        files: nodeRecordFiles,
      }).list();
      expect(listed).toMatchObject({
        kind: "listed",
        records: [{ name: "2026-12-03T09-33-00-000Z-sync-warn-id.json" }],
        temps: 0,
      });
    });
  });

  test("pre-rename failure is a failed, completed DOMAIN_REPORT_WRITE_FAILED write that publishes no record", async () => {
    await inFolderAsync(async (folder) => {
      const base = createRecordFiles();
      const files = {
        ...base,
        rename: () => {
          const error = new Error("rename failed");
          Reflect.set(error, "code", "EACCES");
          throw error;
        },
      };
      const cli = reportCli(definition, {
        ...hostFrom(
          {
            NATHANVALE_SKILLS_STATE_HOME: folder,
            NATHANVALE_SKILLS_RECORDING: "on",
          },
          folder,
          process.versions.bun,
        ),
        now: () => new Date("2026-12-03T09:33:00.000Z"),
        newId: () => "rename-fail-id",
        files,
      });
      const run = runInProcess(cli.contract, cli.setup);
      const ran = await run([...reportArgs]);
      if (ran.kind !== "envelope")
        throw new Error(`Expected an envelope, got ${ran.kind}.`);
      expect(ran.envelope.message).toMatch(
        /^Could not write a record in .+ \(EACCES\); no record was added\. Repair: /,
      );
      expect(ran.envelope).toMatchObject({
        result: {
          causeCode: "DOMAIN_REPORT_WRITE_FAILED",
          exitCode: 3,
          outcome: "failed",
          transactionState: "completed",
          data: null,
        },
      });
      const listed = recordLog<Sample>({
        root: join(folder, "demo-design", "records"),
        format: (record) => `${JSON.stringify(record)}\n`,
        parse: parseSample,
        maxBytes: 4096,
        files: nodeRecordFiles,
      }).list();
      expect(listed).toMatchObject({
        kind: "listed",
        records: [],
        temps: 1,
      });
    });
  });
});
