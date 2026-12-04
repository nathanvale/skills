import { describe, expect, test } from "bun:test";
import { rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { createRecordFiles, recordLog } from "../src/record-log.ts";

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
