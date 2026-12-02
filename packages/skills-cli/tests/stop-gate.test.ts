import { expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder, toolEnv } from "@repo/test-support";
import { leaveUnresolvedCase, whileScopeHeld } from "./support/scope-holder.ts";
import { envelopeOf, runProcess, runSkills } from "./support/skills-process.ts";
import { turboFixture, writeFixturePackage } from "./support/turbo-fixture.ts";

setDefaultTimeout(300_000);

const stopHookPayload = JSON.stringify({
  session_id: "fixture-session",
  transcript_path: "/dev/null",
  cwd: "fixture",
  hook_event_name: "Stop",
  stop_hook_active: false,
});

type Gate = { readonly root: string; readonly stateHome: string };

function withGate(run: (gate: Gate) => void | Promise<void>) {
  return async () => {
    const root = realpathSync(turboFixture("stop-gate-", "echo passing"));
    const stateHome = join(testFolder("stop-gate-state-"), "state");
    try {
      await run({ root, stateHome });
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(join(stateHome, ".."), { recursive: true, force: true });
    }
  };
}

function plantTest(root: string, script: string): void {
  writeFixturePackage(root, { name: "fixture", scripts: { test: script } });
}

function hook(gate: Gate) {
  return runProcess(
    [join(repositoryRoot(), "scripts", "stop-gate.sh"), "--root", gate.root],
    toolEnv({
      CLAUDE_PROJECT_DIR: repositoryRoot(),
      SKILLS_STATE_HOME: gate.stateHome,
    }),
    stopHookPayload,
  );
}

function gateJson(gate: Gate, ...args: string[]) {
  const ran = runSkills(
    [...args, "--json"],
    toolEnv({ SKILLS_STATE_HOME: gate.stateHome }),
  );
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

function attemptsFileOf(gate: Gate): string {
  const digest = createHash("sha256").update(gate.root).digest("hex");
  return join(gate.stateHome, "stop-gate", `${digest}.json`);
}

test(
  "through the hook script, with the Stop payload on stdin, a failing test blocks three stops with exit 2, the fourth steps aside with exit 0, and after the fix the gate passes with the count at 0",
  withGate((gate) => {
    plantTest(gate.root, "echo planted failure 1>&2 && exit 1");
    const stops = [1, 2, 3, 4].map(() => hook(gate));
    expect(stops.map((stop) => stop.exitCode)).toEqual([2, 2, 2, 0]);
    expect(
      stops
        .slice(0, 3)
        .map(
          (stop) => /Stop blocked \(attempt (\d) of 3\)/.exec(stop.stderr)?.[1],
        ),
    ).toEqual(["1", "2", "3"]);
    for (const stop of stops.slice(0, 3)) {
      expect(stop.stderr).toContain("failed: fixture#test (log: ");
      expect(stop.stderr).toContain("planted failure");
      expect(stop.stderr).toContain("Repair: fix each failed task");
      expect(stop.stdout).toBe("");
    }
    expect(stops[3]?.stdout).toContain(
      "Stop gate stepped aside after 3 blocked stops in a row; still failing: fixture#test",
    );
    plantTest(gate.root, "echo passing again");
    const fixed = gateJson(gate, "stop-gate", "--root", gate.root);
    expect(fixed).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          commandIdentity: "skills.stop-gate",
          causeCode: "SUCCESS_COMPLETED",
          data: { blockedAttempts: 0 },
          effects: { completed: ["stop-gate.attempts"] },
        },
      },
    });
    expect(gateJson(gate, "pending")).toMatchObject({
      exitCode: 0,
      envelope: { result: { data: { unfinished: [] } } },
    });
  }),
);

test(
  "a pass after two blocked stops resets the count, so the next failure blocks as attempt 1 again",
  withGate((gate) => {
    plantTest(gate.root, "exit 1");
    expect([hook(gate), hook(gate)].map((stop) => stop.exitCode)).toEqual([
      2, 2,
    ]);
    plantTest(gate.root, "echo passing");
    expect(hook(gate).exitCode).toBe(0);
    plantTest(gate.root, "exit 1");
    expect(hook(gate).stderr).toContain("Stop blocked (attempt 1 of 3)");
  }),
);

function unfinishedOf(envelope: unknown): unknown {
  return Reflect.get(
    Object(
      Reflect.get(Object(Reflect.get(Object(envelope), "result")), "data"),
    ),
    "unfinished",
  );
}

test(
  "a count that does not read back fails unconfirmed and is listed by pending, and the next stop gate for that checkout supersedes the case and runs",
  withGate((gate) => {
    const file = attemptsFileOf(gate);
    mkdirSync(join(file, ".."), { recursive: true });
    symlinkSync("/dev/null", file);
    expect(gateJson(gate, "stop-gate", "--root", gate.root)).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_STOP_GATE_UNCONFIRMED",
          transactionState: "unknown",
          repairAction:
            "Repair: run bun run start -- pending to see the checkout and operation id, check the stop-gate attempt count by hand, then stop again; the next stop gate for that checkout clears the case.",
        },
      },
    });
    const listed = gateJson(gate, "pending");
    expect(listed).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          data: {
            unfinished: [
              {
                commandIdentity: "skills.stop-gate",
                effects: ["stop-gate.attempts"],
                scope: [`checkout ${gate.root}`],
              },
            ],
          },
        },
      },
    });
    const operationId: unknown = Reflect.get(
      Object(Reflect.get(Object(unfinishedOf(listed.envelope)), 0)),
      "operationId",
    );
    rmSync(file);
    expect(gateJson(gate, "stop-gate", "--root", gate.root)).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          causeCode: "SUCCESS_COMPLETED",
          superseded: [operationId],
          data: { blockedAttempts: 0 },
        },
      },
    });
    expect(unfinishedOf(gateJson(gate, "pending").envelope)).toEqual([]);
  }),
);

test(
  "an unfinished change to the same checkout from another command is not superseded, and the stop gate refuses it as unresolved",
  withGate(async (gate) => {
    await leaveUnresolvedCase(gate.stateHome, "checkout", gate.root);
    expect(gateJson(gate, "stop-gate", "--root", gate.root)).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_STOP_GATE_UNRESOLVED",
          handoff: { owner: "human" },
        },
      },
    });
  }),
);

test(
  "a stop gate for a checkout whose count another run is writing is refused as held",
  withGate(async (gate) => {
    const held = await whileScopeHeld(
      gate.stateHome,
      "checkout",
      gate.root,
      () => gateJson(gate, "stop-gate", "--root", gate.root),
    );
    expect(held).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_STOP_GATE_HELD",
          handoff: { owner: "human" },
        },
      },
    });
  }),
);

test(
  "a state folder that is a file cannot take the count, and the stop gate refuses as unavailable",
  withGate((gate) => {
    mkdirSync(join(gate.stateHome, ".."), { recursive: true });
    writeFileSync(gate.stateHome, "not a folder\n");
    expect(gateJson(gate, "stop-gate", "--root", gate.root)).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_STOP_GATE_UNAVAILABLE",
          repairAction:
            "Repair: check the state folder (SKILLS_STATE_HOME) the message names is a writable folder, then stop again.",
        },
      },
    });
  }),
);
