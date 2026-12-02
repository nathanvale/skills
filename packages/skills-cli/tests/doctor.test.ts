import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";

setDefaultTimeout(30_000);

const cli = join(import.meta.dir, "../src/cli.ts");
const claudeInstallCommand =
  "claude plugin marketplace add nathanvale/skills-vendored && claude plugin install nathanvale-skills-vendored@nathanvale-vendored";

function runDoctor(home: string) {
  const ran = Bun.spawnSync(
    [process.execPath, "run", cli, "doctor", "--home", home, "--json"],
    {
      stdout: "pipe",
      stderr: "pipe",
      timeout: 20_000,
      env: { ...process.env, BUN_CONFIG_REGISTRY: "http://127.0.0.1:9" },
    },
  );
  const body: unknown = JSON.parse(ran.stdout.toString());
  return { exitCode: ran.exitCode, body };
}

function recordInstall(home: string, installPath: string): void {
  const plugins = join(home, ".claude", "plugins");
  mkdirSync(plugins, { recursive: true });
  writeFileSync(
    join(plugins, "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: {
        "nathanvale-skills-vendored@nathanvale-vendored": [
          { scope: "user", installPath, version: "synthetic" },
        ],
      },
    }),
  );
}

function withHome(run: (home: string) => void): void {
  const home = testFolder("doctor-home-");
  try {
    run(home);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

test("doctor passes when Claude Code's install record names a readable turborepo skill, and names the slow-lint route", () => {
  withHome((home) => {
    const installPath = join(home, "plugin-cache", "vendored");
    mkdirSync(join(installPath, "skills", "turborepo"), { recursive: true });
    writeFileSync(
      join(installPath, "skills", "turborepo", "SKILL.md"),
      "---\nname: turborepo\n---\n",
    );
    recordInstall(home, installPath);
    const ran = runDoctor(home);
    expect(ran).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          commandIdentity: "skills.doctor",
          causeCode: "SUCCESS_UNCHANGED",
        },
      },
    });
    expect(String(Reflect.get(Object(ran.body), "message"))).toStartWith(
      "The turborepo skill is installed for claude-code. Lint is slow? Run TIMING=1 bunx eslint . (or --stats -f json) and time rules one at a time: the first type-aware rule always looks slowest.",
    );
  });
});

test("doctor refuses with the exact Claude Code install command when nothing is installed", () => {
  withHome((home) => {
    const ran = runDoctor(home);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_TURBOREPO_SKILL_MISSING" } },
    });
    expect(String(Reflect.get(Object(ran.body), "message"))).toStartWith(
      `[turborepo-skill] claude-code has no turborepo skill under ${home}. Repair: ${claudeInstallCommand}`,
    );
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
