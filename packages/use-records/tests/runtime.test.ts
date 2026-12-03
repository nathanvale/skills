import { expect, test } from "bun:test";
import { runInProcess } from "agent-cli-kernel";
import { hostFrom, reportCli } from "../src/index.ts";

const ledger = { active: ["decide.tag"], retired: [] };

async function reportOn(runtimeVersion: string) {
  const run = runInProcess(
    reportCli(
      {
        skill: "demo-design",
        ledger,
        taskKinds: ["other"],
        files: ["SKILL.md"],
      },
      {
        ...hostFrom({}, "/", runtimeVersion),
        stateRoot: {
          ok: false,
          variable: "HOME",
          detail: "No state folder in this test.",
        },
      },
    ),
  );
  const ran = await run([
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
  ]);
  if (ran.kind !== "envelope")
    throw new Error(`Expected an envelope, got ${ran.kind}.`);
  return { message: ran.envelope.message, result: ran.envelope.result };
}

test("another Bun major version is refused with a repair line before anything else", async () => {
  expect(await reportOn("2.0.0")).toMatchObject({
    message:
      "Bun 2.0.0 is not supported; nothing was recorded. Repair: Run this CLI with Bun 1.x, the version the skills repository pins in package.json devEngines.",
    result: {
      causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
      exitCode: 3,
      repairAction:
        "Repair: Run this CLI with Bun 1.x, the version the skills repository pins in package.json devEngines.",
    },
  });
});

test("any Bun 1.x passes the runtime gate and reaches the next check", async () => {
  expect(await reportOn("1.9.0")).toMatchObject({
    result: { causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID" },
  });
});
