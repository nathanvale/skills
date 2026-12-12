import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  anyNumber,
  baseEnv,
  containing,
  entriesIn,
  envelopeOf,
  matching,
  operationsIn,
  recordsIn,
  runCli,
  settledIn,
  switchEnv,
  writersAtBarrier,
} from "@repo/use-records/testing";

setDefaultTimeout(60_000);

const cli = join(import.meta.dir, "..", "dist", "cli.mjs");

const identity = "test-design.report.add";

const cleanUse = [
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

const gapWithoutKind = [
  "report",
  "add",
  "--mode",
  "steer",
  "--task-kind",
  "other",
  "--outcome",
  "gap",
  "--pushback",
  "none",
  "--json",
] as const;

const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
};

const writtenEffects = {
  completed: ["record.write"],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
};

function inState<T>(run: (state: string, records: string) => T): T {
  const state = testFolder("report-transaction-");
  try {
    return run(state, join(state, "test-design", "records"));
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}

function resultOf(envelope: unknown): Record<string, unknown> {
  const result: unknown = Reflect.get(Object(envelope), "result");
  if (typeof result !== "object" || result === null)
    throw new Error(
      `Expected an envelope with a result, got ${JSON.stringify(envelope)}. Rerun: bun test skills/engineering/test-design/tests/report-add-transaction.test.ts`,
    );
  return Object.fromEntries(Object.entries(result));
}

function writtenPath(envelope: unknown): string {
  const path: unknown = Reflect.get(Object(resultOf(envelope).data), "path");
  if (typeof path !== "string")
    throw new Error(
      `Expected data.path in ${JSON.stringify(envelope)}. Rerun: bun test skills/engineering/test-design/tests/report-add-transaction.test.ts`,
    );
  return path;
}

function recordKeyOf(path: string): string {
  return `records/test-design/${basename(path, ".json")}`;
}

function scopeOf(intent: unknown): unknown {
  return Reflect.get(Object(intent), "scope");
}

describe("report add runs its record write as a state transaction", () => {
  test("a written record carries a completed record.write proof and leaves its operation record keyed to the record file", () => {
    inState((state, records) => {
      const ran = runCli(cli, cleanUse, { cwd: state, env: baseEnv(state) });
      const envelope = envelopeOf(ran);
      expect({ exitCode: ran.exitCode, envelope }).toMatchObject({
        exitCode: 0,
        envelope: {
          result: {
            commandIdentity: identity,
            causeCode: "SUCCESS_COMPLETED",
            outcome: "success",
            transactionState: "completed",
            effectClass: "repository-local",
            effects: writtenEffects,
          },
        },
      });
      const path = writtenPath(envelope);
      const [stored, ...others] = recordsIn(records);
      expect(others).toEqual([]);
      expect(join(records, stored?.name ?? "no record")).toBe(path);
      expect(operationsIn(state)).toEqual([
        {
          intent: containing({
            commandIdentity: identity,
            runId: resultOf(envelope).runId,
            effects: ["record.write"],
            scope: containing({
              resources: [
                {
                  resource: "use-record",
                  key: recordKeyOf(path),
                  keys: [`key:${recordKeyOf(path)}`],
                },
              ],
            }),
          }),
          events: [
            { effect: "record.write", format: 1, kind: "effect-started" },
            { effect: "record.write", format: 1, kind: "effect-confirmed" },
            {
              completed: ["record.write"],
              settledAt: anyNumber(),
              format: 1,
              kind: "completion",
            },
          ],
        },
      ]);
    });
  });

  test("a records folder that cannot be made after the write starts is a failed, completed write with a handoff, never a refusal", () => {
    inState((state, records) => {
      writeFileSync(join(state, "test-design"), "not a folder\n");
      const ran = runCli(cli, cleanUse, { cwd: state, env: baseEnv(state) });
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: 3,
        envelope: {
          message: matching(
            /^Could not write a record in .+\/test-design\/records \(ENOTDIR\); no record was added\. Repair: /,
          ),
          result: {
            commandIdentity: identity,
            causeCode: "DOMAIN_REPORT_WRITE_FAILED",
            outcome: "failed",
            transactionState: "completed",
            effects: writtenEffects,
            handoff: {
              owner: "human",
              inspect: [{ kind: "instruction", text: matching(/writable/) }],
            },
          },
        },
      });
      expect(entriesIn(records)).toEqual([]);
      expect(entriesIn(state)).toEqual(["switch-state", "test-design"]);
    });
  });

  test("recording off writes no record, exits 0 and journals record.write as not needed", () => {
    inState((state, records) => {
      const ran = runCli(cli, cleanUse, {
        cwd: state,
        env: { ...switchEnv(state), NATHANVALE_SKILLS_RECORDING: "off" },
      });
      const envelope = envelopeOf(ran);
      expect({ exitCode: ran.exitCode, envelope }).toMatchObject({
        exitCode: 0,
        envelope: {
          message: "Recording is off (variable); skipped.",
          result: {
            commandIdentity: identity,
            causeCode: "SUCCESS_RECORDING_OFF",
            outcome: "success",
            transactionState: "unchanged",
            effects: noEffects,
            data: { outcome: "skipped", cause: "SUCCESS_RECORDING_OFF" },
          },
        },
      });
      expect(entriesIn(records)).toEqual([]);
      expect(entriesIn(state)).toEqual(["switch-state"]);
      expect(operationsIn(state)).toEqual([
        {
          intent: containing({
            commandIdentity: identity,
            runId: resultOf(envelope).runId,
            effects: ["record.write"],
          }),
          events: [
            {
              effect: "record.write",
              reason: "recording is off",
              format: 1,
              kind: "effect-not-needed",
            },
            {
              remaining: [],
              settledAt: anyNumber(),
              format: 1,
              kind: "not-applied",
            },
          ],
        },
      ]);
    });
  });

  test("a refusal before the write opens no transaction and leaves the state folder empty", () => {
    inState((state) => {
      const ran = runCli(cli, gapWithoutKind, {
        cwd: state,
        env: baseEnv(state),
      });
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: 3,
        envelope: {
          result: {
            causeCode: "DOMAIN_REPORT_GAP_MISSING",
            outcome: "refused",
            transactionState: "unchanged",
            effects: noEffects,
          },
        },
      });
      expect(entriesIn(state)).toEqual([]);
    });
  });
});

type RunCase = {
  readonly name: string;
  readonly args: readonly string[];
  readonly env: (state: string) => Readonly<Record<string, string>>;
  readonly prepare: (state: string) => void;
  readonly opensTransaction: boolean;
};

const nothingToPrepare = (): void => undefined;

const runCases: readonly RunCase[] = [
  {
    name: "recording on by variable",
    args: cleanUse,
    env: baseEnv,
    prepare: nothingToPrepare,
    opensTransaction: true,
  },
  {
    name: "recording on by switch file",
    args: cleanUse,
    env: switchEnv,
    prepare: (state) => {
      writeFileSync(
        join(state, "switch.json"),
        `${JSON.stringify({ format: 1, state: "on", until: null })}\n`,
      );
    },
    opensTransaction: true,
  },
  {
    name: "recording off by variable",
    args: cleanUse,
    env: (state) => ({
      ...switchEnv(state),
      NATHANVALE_SKILLS_RECORDING: "off",
    }),
    prepare: nothingToPrepare,
    opensTransaction: true,
  },
  {
    name: "recording off with no switch file",
    args: cleanUse,
    env: switchEnv,
    prepare: nothingToPrepare,
    opensTransaction: true,
  },
  {
    name: "records folder blocked by a file",
    args: cleanUse,
    env: baseEnv,
    prepare: (state) => {
      writeFileSync(join(state, "test-design"), "not a folder\n");
    },
    opensTransaction: true,
  },
  {
    name: "gap without its kind",
    args: gapWithoutKind,
    env: baseEnv,
    prepare: nothingToPrepare,
    opensTransaction: false,
  },
  {
    name: "note one byte over its cap",
    args: [
      ...cleanUse.slice(0, -1),
      "--note",
      `${"\u00e9".repeat(250)}x`,
      "--json",
    ],
    env: baseEnv,
    prepare: nothingToPrepare,
    opensTransaction: false,
  },
];

describe("every report add run either opens one transaction its result proves, or opens none", () => {
  test.each(runCases.map((one) => [one.name, one] as const))(
    "%s",
    (_name, runCase) => {
      inState((state) => {
        runCase.prepare(state);
        const ran = runCli(cli, runCase.args, {
          cwd: state,
          env: runCase.env(state),
        });
        const result = resultOf(envelopeOf(ran));
        const operations = operationsIn(state);
        if (runCase.opensTransaction) {
          expect(
            operations.map((one): Readonly<Record<string, unknown>> => {
              const commandIdentity: unknown = Reflect.get(
                Object(one.intent),
                "commandIdentity",
              );
              const runId: unknown = Reflect.get(Object(one.intent), "runId");
              return { commandIdentity, runId };
            }),
          ).toEqual([{ commandIdentity: identity, runId: result.runId }]);
          expect(result.effectClass).toBe("repository-local");
          return;
        }
        expect({
          operations,
          outcome: result.outcome,
          transactionState: result.transactionState,
          state: entriesIn(state),
        }).toEqual({
          operations: [],
          outcome: "refused",
          transactionState: "unchanged",
          state: [],
        });
      });
    },
  );
});

function inReadOnlyState<T>(run: (state: string) => T): T {
  return inState((state) => {
    chmodSync(state, 0o500);
    try {
      return run(state);
    } finally {
      chmodSync(state, 0o700);
    }
  });
}

describe("an unusable state folder refuses report add with exit 3, even with recording off, since a changing command needs a state proof for every success", () => {
  test("a relative state home refuses DOMAIN_REPORT_STATE_ROOT_INVALID and makes no folder", () => {
    inState((state) => {
      const ran = runCli(cli, cleanUse, {
        cwd: state,
        env: {
          ...switchEnv(state),
          NATHANVALE_SKILLS_STATE_HOME: "relative-state",
          NATHANVALE_SKILLS_RECORDING: "off",
        },
      });
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: 3,
        envelope: {
          message: matching(/^NATHANVALE_SKILLS_STATE_HOME: .+ Repair: /),
          result: {
            commandIdentity: identity,
            causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID",
            outcome: "refused",
            transactionState: "unchanged",
            effects: noEffects,
          },
        },
      });
      expect(entriesIn(state)).toEqual([]);
    });
  });

  test.each(["off", "on"])(
    "a read-only state home with recording %s refuses DOMAIN_REPORT_STATE_UNAVAILABLE and writes nothing",
    (recording) => {
      inReadOnlyState((state) => {
        const ran = runCli(cli, cleanUse, {
          cwd: state,
          env: { ...switchEnv(state), NATHANVALE_SKILLS_RECORDING: recording },
        });
        expect({
          exitCode: ran.exitCode,
          envelope: envelopeOf(ran),
        }).toMatchObject({
          exitCode: 3,
          envelope: {
            message: matching(
              /^No record was added \(unavailable\)\. Repair: /,
            ),
            result: {
              commandIdentity: identity,
              causeCode: "DOMAIN_REPORT_STATE_UNAVAILABLE",
              outcome: "refused",
              transactionState: "unchanged",
              effects: noEffects,
              handoff: {
                owner: "human",
                inspect: [
                  {
                    kind: "command",
                    command: "test-design.report.switch.pending",
                  },
                ],
              },
            },
          },
        });
        expect(entriesIn(state)).toEqual([]);
      });
    },
  );
});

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
