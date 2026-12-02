import { expect, setDefaultTimeout, test } from "bun:test";
import { rmSync } from "node:fs";
import { testFolder } from "@repo/test-support";
import {
  installTurborepoSkill,
  sessionFreeEnv,
} from "./support/doctor-home.ts";
import { runSkills } from "./support/skills-process.ts";
import { turboFixture } from "./support/turbo-fixture.ts";

setDefaultTimeout(300_000);

const claudeInstallCommand =
  "claude plugin marketplace add nathanvale/skills-vendored && claude plugin install nathanvale-skills-vendored@nathanvale-vendored";

function withSetup(
  testScript: string,
  skillInstalled: boolean,
  run: (root: string, home: string) => void,
): void {
  const root = turboFixture("setup-", testScript);
  const home = testFolder("setup-home-");
  try {
    if (skillInstalled) installTurborepoSkill(home);
    run(root, home);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
}

function setup(root: string, home: string) {
  return runSkills(["setup", "--root", root, "--home", home], sessionFreeEnv());
}

test("setup prints Ready. when the doctor's checks pass and the build and test tasks pass", () => {
  withSetup("echo passing", true, (root, home) => {
    expect(setup(root, home)).toEqual({
      exitCode: 0,
      stdout: `Ready.\n{\n  "root": "${root}"\n}\n`,
      stderr: "",
    });
  });
});

test("setup stops at the doctor step with the doctor's repair when the turborepo skill is missing", () => {
  withSetup("echo passing", false, (root, home) => {
    expect(setup(root, home)).toEqual({
      exitCode: 3,
      stdout: "",
      stderr: `skills: Setup stopped at the doctor step: claude-code has no turborepo skill under ${home}. Repair: ${claudeInstallCommand}, then run bun run setup again. [DOMAIN_SETUP_DOCTOR_STEP_FAILED]\n`,
    });
  });
});

test("setup stops at the tasks step naming the failed task and a repair", () => {
  withSetup("echo planted failure 1>&2 && exit 1", true, (root, home) => {
    const ran = setup(root, home);
    expect({
      exitCode: ran.exitCode,
      stdout: ran.stdout,
      step: ran.stderr.startsWith(
        "skills: Setup stopped at the tasks step: failed: fixture#test (log: ",
      ),
      output: ran.stderr.includes("planted failure"),
      repair: ran.stderr.includes(
        "Repair: read each failed task's log file above",
      ),
      cause: ran.stderr.endsWith("[DOMAIN_SETUP_TASKS_STEP_FAILED]\n"),
    }).toEqual({
      exitCode: 3,
      stdout: "",
      step: true,
      output: true,
      repair: true,
      cause: true,
    });
  });
});

test("setup inside an agent session without AGENT=1 still prints Ready. and adds the agent-env warning", () => {
  withSetup("echo passing", true, (root, home) => {
    expect(
      runSkills(
        ["setup", "--root", root, "--home", home],
        sessionFreeEnv({ CLAUDECODE: "1" }),
      ).stdout,
    ).toStartWith(
      "Ready. Warning [agent-env]: this agent session (CLAUDECODE) is missing AGENT=1 and NO_COLOR=1. Repair: export AGENT=1 NO_COLOR=1 in this agent's environment.\n",
    );
  });
});
