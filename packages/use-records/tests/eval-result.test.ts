import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { parseEvalResult } from "../src/index.ts";
import { nodeRecordFiles, recordLog } from "../src/record-log.ts";
import { recordMaxBytes } from "../src/use-record-types.ts";

const commitOld = "a".repeat(40);
const commitNew = "b".repeat(40);

const validResultObject = {
  format: 1,
  time: "2026-12-06T04:00:00.000Z",
  arm: { kind: "old", commit: commitOld },
  pins: {
    model: "gemini-4-neon-medium",
    harness: "neon-run-v1",
    turnLimit: 12,
  },
  passed: false,
  checks: [{ name: "ignores-cwd-dotenv", exitCode: 1 }],
  costUsd: 0.42,
} as const;

describe("parseEvalResult", () => {
  test("parses valid old, new and no-skill trial results and copies only named fields", () => {
    const oldParsed = parseEvalResult(
      JSON.stringify({ ...validResultObject, extraField: "ignored" }),
    );
    expect(oldParsed.ok).toBe(true);
    if (!oldParsed.ok) return;
    expect(oldParsed.value.format).toBe(1);
    expect(oldParsed.value.time.value).toBe("2026-12-06T04:00:00.000Z");
    expect(oldParsed.value.arm.kind).toBe("old");
    if (oldParsed.value.arm.kind === "old")
      expect(oldParsed.value.arm.commit.value).toBe(commitOld);
    expect(oldParsed.value.pins.turnLimit.value).toBe(12);
    expect(oldParsed.value.costUsd).toBe(0.42);
    expect(Object.keys(oldParsed.value)).not.toContain("extraField");

    const newParsed = parseEvalResult(
      JSON.stringify({
        ...validResultObject,
        arm: { kind: "new", commit: commitNew },
        passed: true,
        checks: [{ name: "ignores-cwd-dotenv", exitCode: 0 }],
        costUsd: undefined,
      }),
    );
    expect(newParsed.ok).toBe(true);
    if (newParsed.ok) {
      expect(newParsed.value.arm.kind).toBe("new");
      expect(Object.hasOwn(newParsed.value, "costUsd")).toBe(false);
    }

    const noSkillParsed = parseEvalResult(
      JSON.stringify({
        ...validResultObject,
        arm: { kind: "no-skill" },
        passed: false,
      }),
    );
    expect(noSkillParsed.ok).toBe(true);
    if (noSkillParsed.ok)
      expect(noSkillParsed.value.arm).toEqual({ kind: "no-skill" });
  });

  test("refuses unknown numeric formats with unknown-format", () => {
    for (const format of [0, 2, 3, 99]) {
      expect(
        parseEvalResult(JSON.stringify({ ...validResultObject, format })),
      ).toEqual({ ok: false, problem: "unknown-format" });
    }
  });

  const fieldRefusals: readonly (readonly [
    string,
    string,
    string | undefined,
  ])[] = [
    ["invalid JSON", "{bad json", undefined],
    ["non-object JSON", "[]", undefined],
    [
      "non-numeric format",
      JSON.stringify({ ...validResultObject, format: "1" }),
      "format",
    ],
    [
      "invalid time",
      JSON.stringify({ ...validResultObject, time: "2026-12-06" }),
      "time",
    ],
    [
      "non-object arm",
      JSON.stringify({ ...validResultObject, arm: "old" }),
      "arm",
    ],
    [
      "unknown arm kind",
      JSON.stringify({ ...validResultObject, arm: { kind: "baseline" } }),
      "arm.kind",
    ],
    [
      "short sha on old arm",
      JSON.stringify({
        ...validResultObject,
        arm: { kind: "old", commit: "abc123" },
      }),
      "arm.commit",
    ],
    [
      "commit present on no-skill arm",
      JSON.stringify({
        ...validResultObject,
        arm: { kind: "no-skill", commit: commitOld },
      }),
      "arm.commit",
    ],
    [
      "non-object pins",
      JSON.stringify({ ...validResultObject, pins: null }),
      "pins",
    ],
    [
      "empty model pin",
      JSON.stringify({
        ...validResultObject,
        pins: { ...validResultObject.pins, model: "  " },
      }),
      "pins.model",
    ],
    [
      "empty harness pin",
      JSON.stringify({
        ...validResultObject,
        pins: { ...validResultObject.pins, harness: "" },
      }),
      "pins.harness",
    ],
    [
      "zero turnLimit pin",
      JSON.stringify({
        ...validResultObject,
        pins: { ...validResultObject.pins, turnLimit: 0 },
      }),
      "pins.turnLimit",
    ],
    [
      "non-boolean passed",
      JSON.stringify({ ...validResultObject, passed: "yes" }),
      "passed",
    ],
    [
      "non-array checks",
      JSON.stringify({ ...validResultObject, checks: "ok" }),
      "checks",
    ],
    [
      "empty checks array",
      JSON.stringify({ ...validResultObject, checks: [] }),
      "checks",
    ],
    [
      "passed true when a check exited non-zero",
      JSON.stringify({
        ...validResultObject,
        passed: true,
        checks: [{ name: "a", exitCode: 1 }],
      }),
      "passed",
    ],
    [
      "passed false when every check exited 0",
      JSON.stringify({
        ...validResultObject,
        passed: false,
        checks: [{ name: "a", exitCode: 0 }],
      }),
      "passed",
    ],
    [
      "check with non-integer exitCode",
      JSON.stringify({
        ...validResultObject,
        checks: [{ name: "a", exitCode: 1.5 }],
      }),
      "checks",
    ],
    [
      "negative costUsd",
      JSON.stringify({ ...validResultObject, costUsd: -0.01 }),
      "costUsd",
    ],
    [
      "string costUsd",
      JSON.stringify({ ...validResultObject, costUsd: "0.42" }),
      "costUsd",
    ],
  ];

  test.each(fieldRefusals)("refuses %s", (_label, raw, field) => {
    const parsed = parseEvalResult(raw);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.problem).toBe("unparseable");
    expect(parsed.field).toBe(field);
  });

  test("refuses oversized and non-regular files through recordLog", () => {
    const folder = testFolder("eval-result-log");
    try {
      writeFileSync(
        join(folder, "01-valid.json"),
        `${JSON.stringify(validResultObject)}\n`,
      );
      writeFileSync(
        join(folder, "02-oversized.json"),
        JSON.stringify({
          ...validResultObject,
          checks: [{ name: "x".repeat(recordMaxBytes + 100), exitCode: 0 }],
        }),
      );
      mkdirSync(join(folder, "03-dir.json"));

      const listing = recordLog({
        root: folder,
        format: () => "",
        parse: parseEvalResult,
        maxBytes: recordMaxBytes,
        files: nodeRecordFiles,
      }).list();

      expect(listing.kind).toBe("listed");
      if (listing.kind !== "listed") return;
      expect(listing.records.length).toBe(1);
      expect(listing.refused).toEqual([
        { name: "02-oversized.json", problem: "oversized" },
        { name: "03-dir.json", problem: "unparseable" },
      ]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("enforces exact 16_384 vs 16_385 byte cap and refuses symlinks and FIFOs atomically via recordLog", () => {
    const folder = testFolder("eval-result-boundaries");
    try {
      const base = JSON.stringify(validResultObject);
      const exactPad = recordMaxBytes - Buffer.byteLength(base, "utf8");
      const exactContent = `${base}${" ".repeat(exactPad)}`;
      expect(Buffer.byteLength(exactContent, "utf8")).toBe(recordMaxBytes);
      writeFileSync(join(folder, "01-exact.json"), exactContent);
      writeFileSync(join(folder, "02-over-by-one.json"), `${exactContent} `);

      const outside = testFolder("eval-result-outside");
      try {
        const target = join(outside, "target.json");
        writeFileSync(target, `${base}\n`);
        symlinkSync(target, join(folder, "03-link.json"));

        const mkfifo = Bun.spawnSync(["mkfifo", join(folder, "04-fifo.json")], {
          env: { PATH: process.env.PATH ?? "" },
        });
        expect(mkfifo.exitCode).toBe(0);

        const listing = recordLog({
          root: folder,
          format: () => "",
          parse: parseEvalResult,
          maxBytes: recordMaxBytes,
          files: nodeRecordFiles,
        }).list();

        expect(listing.kind).toBe("listed");
        if (listing.kind !== "listed") return;
        expect(listing.records.map((entry) => entry.name)).toEqual([
          "01-exact.json",
        ]);
        expect(listing.refused).toEqual([
          { name: "02-over-by-one.json", problem: "oversized" },
          { name: "03-link.json", problem: "unparseable" },
          { name: "04-fifo.json", problem: "unparseable" },
        ]);
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("parses generated valid trials across arms and costs", () => {
    for (let index = 0; index < 15; index += 1) {
      const hex = index.toString(16).padStart(40, "0");
      const arm =
        index % 3 === 0
          ? { kind: "old", commit: hex }
          : index % 3 === 1
            ? { kind: "new", commit: hex }
            : { kind: "no-skill" };
      const parsed = parseEvalResult(
        JSON.stringify({
          format: 1,
          time: `2026-12-06T04:00:${String(index).padStart(2, "0")}.000Z`,
          arm,
          pins: {
            model: `m-${String(index)}`,
            harness: "neon",
            turnLimit: index + 1,
          },
          passed: index % 2 === 0,
          checks: [{ name: `check-${String(index)}`, exitCode: index % 2 }],
          ...(index % 2 === 0 ? { costUsd: index * 0.1 } : {}),
        }),
      );
      expect(parsed.ok).toBe(true);
    }
  });
});
