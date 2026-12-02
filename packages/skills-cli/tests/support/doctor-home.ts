import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function recordInstall(home: string, installPath: string): void {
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

export function installTurborepoSkill(home: string): void {
  const installPath = join(home, "plugin-cache", "vendored");
  mkdirSync(join(installPath, "skills", "turborepo"), { recursive: true });
  writeFileSync(
    join(installPath, "skills", "turborepo", "SKILL.md"),
    "---\nname: turborepo\n---\n",
  );
  recordInstall(home, installPath);
}
