import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  installTurborepoSkill,
  recordInstall,
  sessionFreeEnv,
} from "./support/doctor-home.ts";
import { envelopeOf, runSkills } from "./support/skills-process.ts";

setDefaultTimeout(30_000);

const claudeInstallCommand =
  "claude plugin marketplace add nathanvale/skills-vendored && claude plugin install nathanvale-skills-vendored@nathanvale-vendored";

function runDoctor(home: string, extra: Readonly<Record<string, string>> = {}) {
  const ran = runSkills(
    ["doctor", "--home", home, "--json"],
    sessionFreeEnv(extra),
  );
  return { exitCode: ran.exitCode, body: envelopeOf(ran) };
}

function withHome(run: (home: string) => void): void {
  const home = testFolder("doctor-home-");
  try {
    run(home);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test("doctor passes when Claude Code's install record names a readable turborepo skill", () => {
  withHome((home) => {
    const installPath = join(home, "plugin-cache", "vendored");
    mkdirSync(join(installPath, "skills", "turborepo"), { recursive: true });
    writeFileSync(
      join(installPath, "skills", "turborepo", "SKILL.md"),
      "---\nname: turborepo\n---\n",
    );
    recordInstall(home, installPath);
    expect(runDoctor(home)).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          commandIdentity: "skills.doctor",
          causeCode: "SUCCESS_UNCHANGED",
        },
      },
    });
  });
});

test("doctor refuses with the exact Claude Code install command when nothing is installed", () => {
  withHome((home) => {
    expect(runDoctor(home)).toMatchObject({
      exitCode: 3,
      body: {
        message: `[turborepo-skill] claude-code has no turborepo skill under ${home}. Repair: ${claudeInstallCommand}`,
        result: { causeCode: "DOMAIN_TURBOREPO_SKILL_MISSING" },
      },
    });
  });
});

test("doctor refuses when the install record names a folder without the turborepo skill", () => {
  withHome((home) => {
    const installPath = join(home, "plugin-cache", "vendored");
    mkdirSync(join(installPath, "skills", "gog"), { recursive: true });
    recordInstall(home, installPath);
    expect(runDoctor(home)).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_TURBOREPO_SKILL_MISSING" } },
    });
  });
});

test.each([
  [
    "CLAUDECODE=1 without AGENT or NO_COLOR",
    { CLAUDECODE: "1" },
    ["AGENT", "NO_COLOR"],
  ],
  [
    "CODEX_THREAD_ID with AGENT=1 only",
    { CODEX_THREAD_ID: "t", AGENT: "1" },
    ["NO_COLOR"],
  ],
  [
    "GEMINI_CLI with NO_COLOR=1 only",
    { GEMINI_CLI: "1", NO_COLOR: "1" },
    ["AGENT"],
  ],
  [
    "COPILOT_CLI with AGENT=0",
    { COPILOT_CLI: "1", AGENT: "0", NO_COLOR: "1" },
    ["AGENT"],
  ],
] as const)(
  "inside an agent session (%s) the doctor still succeeds and warns, in message and data, with the agent-env repair",
  (_name, session, missing) => {
    withHome((home) => {
      installTurborepoSkill(home);
      const ran = runDoctor(home, session);
      expect(ran).toMatchObject({
        exitCode: 0,
        body: {
          result: {
            causeCode: "SUCCESS_UNCHANGED",
            data: {
              warnings: [
                {
                  check: "agent-env",
                  missing,
                  repair:
                    "export AGENT=1 NO_COLOR=1 in this agent's environment",
                },
              ],
            },
          },
        },
      });
      expect(Reflect.get(Object(ran.body), "message")).toContain(
        "Warning [agent-env]",
      );
    });
  },
);

test.each([
  [
    "inside an agent session with AGENT=1 NO_COLOR=1",
    { AI_AGENT: "x", AGENT: "1", NO_COLOR: "1" },
  ],
  ["outside any agent session", {}],
] as const)("the doctor is silent about agent-env %s", (_name, session) => {
  withHome((home) => {
    installTurborepoSkill(home);
    expect(runDoctor(home, session)).toMatchObject({
      exitCode: 0,
      body: {
        message: "The turborepo skill is installed for claude-code.",
        result: { data: { warnings: [] } },
      },
    });
  });
});

test("a doctor refusal inside an agent session also carries the agent-env warning", () => {
  withHome((home) => {
    expect(runDoctor(home, { CLAUDECODE: "1" })).toMatchObject({
      exitCode: 3,
      body: {
        message: `[turborepo-skill] claude-code has no turborepo skill under ${home}. Repair: ${claudeInstallCommand} Warning [agent-env]: this agent session (CLAUDECODE) is missing AGENT=1 and NO_COLOR=1. Repair: export AGENT=1 NO_COLOR=1 in this agent's environment.`,
      },
    });
  });
});
