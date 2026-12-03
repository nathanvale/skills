import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toolEnv } from "@repo/test-support";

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

const agentMarkers = [
  "CLAUDECODE",
  "AI_AGENT",
  "CODEX_SANDBOX",
  "CODEX_THREAD_ID",
  "GEMINI_CLI",
  "CURSOR_AGENT",
  "COPILOT_CLI",
  "AGENT",
  "NO_COLOR",
];

export function sessionFreeEnv(
  extra: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const env = toolEnv();
  for (const name of agentMarkers) delete env[name];
  return { ...env, ...extra };
}
