import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  baseEnv,
  entriesIn,
  killedWriter,
  recordsIn,
  runCli,
  writersAtBarrier,
} from "@repo/use-records/testing";

setDefaultTimeout(60_000);

const cli = join(import.meta.dir, "..", "dist", "cli.mjs");

type Fields = Readonly<Record<string, readonly string[]>>;

const gapUse: Fields = {
  "--mode": ["steer"],
  "--task-kind": ["durable-state"],
  "--rule": ["row.crash-consistency", "decide.independent-reader"],
  "--file": ["situations.md", "SKILL.md"],
  "--outcome": ["gap"],
  "--gap": ["not-reached"],
  "--gap-rule": ["row.crash-consistency"],
  "--pushback": ["none"],
  "--note": ["Skipped the crash row until the review asked for it."],
};

function argsOf(fields: Fields): readonly string[] {
  return [
    "report",
    "add",
    ...Object.entries(fields).flatMap(([option, values]) =>
      values.flatMap((value) => [option, value]),
    ),
    "--json",
  ];
}

function withField(
  fields: Fields,
  option: string,
  values: readonly string[],
): Fields {
  return { ...fields, [option]: values };
}

function inState<T>(run: (state: string, records: string) => T): T {
  const state = testFolder("report-state-");
  try {
    return run(state, join(state, "test-design", "records"));
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}

describe("report add under concurrency and a crash", () => {
  test.each([2, 8])(
    "%i writers held at a start barrier all land, one file each",
    async (count) => {
      const state = testFolder("report-state-");
      try {
        const ran = await writersAtBarrier(
          count,
          cli,
          (index) =>
            argsOf(withField(gapUse, "--note", [`Writer ${String(index)}.`])),
          { cwd: state, env: baseEnv(state) },
        );
        expect(
          ran.map((one) => ({ exitCode: one.exitCode, stderr: one.stderr })),
        ).toEqual(
          Array.from({ length: count }, () => ({ exitCode: 0, stderr: "" })),
        );
        const stored = recordsIn(join(state, "test-design", "records"));
        expect(
          stored
            .map((file): unknown => Reflect.get(Object(file.body), "note"))
            .toSorted(),
        ).toEqual(
          Array.from(
            { length: count },
            (_, index) => `Writer ${String(index)}.`,
          ).toSorted(),
        );
        expect(new Set(stored.map((file) => file.name)).size).toBe(count);
      } finally {
        rmSync(state, { recursive: true, force: true });
      }
    },
  );

  test("a writer killed between its temp write and its rename leaves no record and blocks no later write", () => {
    inState((state, records) => {
      const killed = Bun.spawnSync(
        [...killedWriter(records, "2026-12-03T09-33-00-000Z-killed")],
        { cwd: state, stdout: "pipe", stderr: "pipe", timeout: 20_000 },
      );
      expect({
        signal: killed.signalCode,
        stderr: killed.stderr.toString(),
      }).toEqual({
        signal: "SIGKILL",
        stderr: "",
      });
      expect(entriesIn(records)).toEqual([
        ".2026-12-03T09-33-00-000Z-killed.json.tmp",
      ]);
      expect(recordsIn(records)).toEqual([]);
      const later = runCli(cli, argsOf(gapUse), {
        cwd: state,
        env: baseEnv(state),
      });
      expect(later.exitCode).toBe(0);
      expect(recordsIn(records)).toHaveLength(1);
    });
  });
});
