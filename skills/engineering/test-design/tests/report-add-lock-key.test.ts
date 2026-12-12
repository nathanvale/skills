import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  baseEnv,
  containing,
  envelopeOf,
  operationsIn,
  recordsIn,
  runCli,
  settledIn,
  writersAtBarrier,
} from "@repo/use-records/testing";
import {
  cleanUse,
  cli,
  inState,
  recordKeyOf,
  resultOf,
  writtenPath,
} from "./transaction-harness.ts";

setDefaultTimeout(60_000);

function scopeOf(intent: unknown): unknown {
  return Reflect.get(Object(intent), "scope");
}

const stateKeyCharacters = /^[\p{L}\p{N}._:/@+-]$/u;

const outsideKeyCharacters = Array.from(
  { length: 0x7e - 0x20 + 1 },
  (_, index) => String.fromCodePoint(0x20 + index),
)
  .filter((character) => character !== "/")
  .filter((character) => !stateKeyCharacters.test(character))
  .join("");

const unkeyableStateHomes: readonly (readonly [string, string])[] = [
  [
    "every printable character outside the state key pattern",
    `home ${outsideKeyCharacters}`,
  ],
  ["a path longer than a state key", "h".repeat(240)],
];

describe("the record write lock key stays a valid state key whatever the state home path holds", () => {
  test.each(unkeyableStateHomes)(
    "a state home with %s keeps a known scope keyed to the record file",
    (_name, folder) => {
      inState((parent) => {
        const state = join(parent, folder);
        mkdirSync(state);
        const ran = runCli(cli, cleanUse, { cwd: state, env: baseEnv(state) });
        const envelope = envelopeOf(ran);
        expect({ exitCode: ran.exitCode, envelope }).toMatchObject({
          exitCode: 0,
          envelope: { result: { causeCode: "SUCCESS_COMPLETED" } },
        });
        const key = recordKeyOf(writtenPath(envelope));
        expect(operationsIn(state).map((one) => scopeOf(one.intent))).toEqual([
          containing({
            unknown: false,
            resources: [{ resource: "use-record", key, keys: [`key:${key}`] }],
          }),
        ]);
      });
    },
  );

  test("16 parallel writers under a state home with a space all complete, one record file each", async () => {
    const parent = testFolder("report-transaction-");
    try {
      const state = join(parent, "with space");
      mkdirSync(state);
      const ran = await writersAtBarrier(16, cli, () => cleanUse, {
        cwd: state,
        env: baseEnv(state),
      });
      expect(
        ran.map((one) => ({
          exitCode: one.exitCode,
          stderr: one.stderr,
          causeCode: resultOf(JSON.parse(one.stdout)).causeCode,
        })),
      ).toEqual(
        Array.from({ length: 16 }, () => ({
          exitCode: 0,
          stderr: "",
          causeCode: "SUCCESS_COMPLETED",
        })),
      );
      expect(recordsIn(join(state, "test-design", "records"))).toHaveLength(16);
      const scopes = [...operationsIn(state), ...settledIn(state)].map((one) =>
        scopeOf(one.intent),
      );
      expect(scopes).toHaveLength(16);
      expect(scopes).toEqual(
        Array.from({ length: 16 }, () => containing({ unknown: false })),
      );
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });
});
