import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync } from "node:fs";
import {
  entriesIn,
  envelopeOf,
  matching,
  runCli,
  switchEnv,
} from "@repo/use-records/testing";
import {
  cleanUse,
  cli,
  identity,
  inState,
  noEffects,
} from "./transaction-harness.ts";

setDefaultTimeout(60_000);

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
