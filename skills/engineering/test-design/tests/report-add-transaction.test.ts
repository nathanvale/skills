import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  switchEnv,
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
                { resource: "use-record", key: path, keys: [`key:${path}`] },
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
