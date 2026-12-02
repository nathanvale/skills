import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";

setDefaultTimeout(30_000);

const cli = join(import.meta.dir, "../src/cli.ts");
const claudeInstallCommand =
  "claude plugin marketplace add nathanvale/skills-vendored && claude plugin install nathanvale-skills-vendored@nathanvale-vendored";

function runDoctor(home: string, root: string = home) {
  const ran = Bun.spawnSync(
    [
      process.execPath,
      "run",
      cli,
      "doctor",
      "--home",
      home,
      "--root",
      root,
      "--json",
    ],
    { stdout: "pipe", stderr: "pipe", timeout: 20_000 },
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

function installTurborepoSkill(home: string): void {
  const installPath = join(home, "plugin-cache", "vendored");
  mkdirSync(join(installPath, "skills", "turborepo"), { recursive: true });
  writeFileSync(
    join(installPath, "skills", "turborepo", "SKILL.md"),
    "---\nname: turborepo\n---\n",
  );
  recordInstall(home, installPath);
}

function plantFallowCache(root: string, bytes: number): void {
  const cache = join(root, ".fallow", "audit");
  mkdirSync(cache, { recursive: true });
  const file = join(cache, "snapshot.bin");
  writeFileSync(file, "");
  truncateSync(file, bytes);
}

test("doctor warns with the prune command when the .fallow cache is above 512 MB", () => {
  withHome((home) => {
    installTurborepoSkill(home);
    plantFallowCache(home, 600 * 1024 * 1024);
    expect(runDoctor(home)).toMatchObject({
      exitCode: 0,
      body: {
        message: `The turborepo skill is installed for claude-code.; [fallow-cache] ${join(home, ".fallow")} holds 600 MB, above 512 MB. Repair: bunx fallow audit-cache prune`,
        result: { causeCode: "SUCCESS_UNCHANGED" },
      },
    });
  });
});

test("doctor stays quiet about a .fallow cache at or below 512 MB", () => {
  withHome((home) => {
    installTurborepoSkill(home);
    plantFallowCache(home, 512 * 1024 * 1024);
    expect(runDoctor(home)).toMatchObject({
      exitCode: 0,
      body: { message: "The turborepo skill is installed for claude-code." },
    });
  });
});
