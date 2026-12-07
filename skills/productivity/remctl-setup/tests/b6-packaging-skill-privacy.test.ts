import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { repositoryRoot } from "@repo/test-support";
import { packageRoot } from "./support/fake-remctl.ts";

const excludedDirs = new Set([
  "node_modules",
  ".coverage",
  ".turbo",
  ".test-results",
]);

function walkPackageFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (excludedDirs.has(entry)) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkPackageFiles(full));
    } else if (stat.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scanTextForLeaks(
  content: string,
  runnerHome: string | undefined,
  runnerUser: string | undefined,
): string[] {
  const leaks: string[] = [];
  const forbiddenPatterns: readonly (readonly [string, RegExp])[] = [
    ["users-root", /\/Users\//],
    ["home-root", /\/home\//],
    ["private-var", /\/private\/var\//],
    ["var-folders", /\/var\/folders\//],
  ];
  for (const [label, pattern] of forbiddenPatterns) {
    if (pattern.test(content)) leaks.push(label);
  }
  if (runnerHome !== undefined && runnerHome.length > 1) {
    if (content.includes(runnerHome)) leaks.push("runner-home");
  }
  if (runnerUser !== undefined && runnerUser.length > 1) {
    const escapedUser = escapeRegExp(runnerUser);
    const identityPattern = new RegExp(
      `(?:\\/(?:Users|home)\\/${escapedUser}(?:\\/|$)|~${escapedUser}(?:\\/|$)|\\b(?:USER|LOGNAME|HOME)=${escapedUser}\\b|${escapedUser}@[a-zA-Z0-9.-]+)`,
    );
    if (identityPattern.test(content)) leaks.push("runner-user-identity");
  }
  return leaks;
}

describe("B6: manifests, READMEs, SKILL.md walkthrough, and privacy scan", () => {
  test("manifests and READMEs list remctl-setup", () => {
    const root = repositoryRoot();
    const pluginJson: unknown = JSON.parse(
      readFileSync(join(root, "plugin.json"), "utf8"),
    );
    const claudePluginJson: unknown = JSON.parse(
      readFileSync(join(root, ".claude-plugin", "plugin.json"), "utf8"),
    );
    const rootPackageJson: unknown = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    );
    const rootReadme = readFileSync(join(root, "README.md"), "utf8");
    const bucketReadme = readFileSync(
      join(root, "skills", "productivity", "README.md"),
      "utf8",
    );

    const expectedEntry = "./skills/productivity/remctl-setup";
    expect(Reflect.get(Object(pluginJson), "skills")).toContain(expectedEntry);
    expect(Reflect.get(Object(claudePluginJson), "skills")).toContain(
      expectedEntry,
    );
    const piSection: unknown = Reflect.get(Object(rootPackageJson), "pi");
    expect(Reflect.get(Object(piSection), "skills")).toContain(expectedEntry);
    expect(rootReadme).toContain("./skills/productivity/remctl-setup/SKILL.md");
    expect(bucketReadme).toContain("./remctl-setup/SKILL.md");
  });

  test("SKILL.md holds every guarded walkthrough step, all five attended steps, Raycast Install click, host kickstart, onboard --json --no-mcp, and privacy line", () => {
    const skillMd = readFileSync(join(packageRoot, "SKILL.md"), "utf8");

    expect(skillMd).not.toMatch(/[\u2013\u2014]/);
    expect(skillMd).toContain("bun --no-env-file");
    expect(skillMd).toContain("dist/cli.mjs doctor");

    expect(skillMd).toMatch(/^### 1\..*`worst` is `ok`/m);
    expect(skillMd).toMatch(/^### 2\..*`installed` or `identity` fails/m);
    expect(skillMd).toMatch(/^### 3\..*`ready` or a permission finding fails/m);
    expect(skillMd).toMatch(/^### 4\..*Connect AI apps/m);
    expect(skillMd).toMatch(/^### 5\..*`version` warns `behind-latest`/m);

    const step2Match = /^### 2\.[\s\S]*?(?=^### 3\.)/m.exec(skillMd);
    expect(step2Match).not.toBeNull();
    const step2Body = step2Match?.[0] ?? "";
    expect(step2Body).toMatch(/^1\.\s+\*\*Gatekeeper's Open\*\*/m);
    expect(step2Body).toMatch(/^2\.\s+\*\*Mac password\*\*/m);
    expect(step2Body).toMatch(/^3\.\s+\*\*Reminders Allow\*\*/m);
    expect(step2Body).toMatch(/^4\.\s+\*\*Automation Allow\*\*/m);
    expect(step2Body).toMatch(/^5\.\s+\*\*Full Disk Access\*\*/m);

    expect(skillMd).toContain(
      'launchctl kickstart -k "gui/$(id -u)/net.macstories.remctl.capability-host"',
    );
    expect(skillMd).toContain("remctl onboard --json --no-mcp");
    expect(skillMd).not.toMatch(/\bremctl onboard(?!\s+--json\s+--no-mcp)\b/);

    expect(skillMd).toContain("claude plugin marketplace add viticci/remctl");
    expect(skillMd).toContain("claude plugin install remctl@remctl");
    expect(skillMd).toContain("remctl mcp install --client codex");
    expect(skillMd).toContain("remctl mcp install --client claude-desktop");
    expect(skillMd).toContain("remctl mcp config --format hermes");
    expect(skillMd).toContain("remctl <command> --json");
    expect(skillMd).toContain('open "raycast://extensions/viticci/remctl"');
    expect(skillMd).toContain("Install");
    expect(skillMd).toContain("Tailscale");
    expect(skillMd).toContain("never reads reminders");
  });

  test("whole-package privacy scan finds no host paths or runner identity leaks, and catches a planted leak", () => {
    const plantedSample = `path: ${["", "Users", "example", "file"].join("/")}`;
    expect(
      scanTextForLeaks(plantedSample, process.env.HOME, process.env.USER),
    ).toContain("users-root");

    const files = walkPackageFiles(packageRoot);
    expect(files.length).toBeGreaterThan(0);
    const findings: {
      readonly file: string;
      readonly leaks: readonly string[];
    }[] = [];
    for (const file of files) {
      if (basename(file) === "b6-packaging-skill-privacy.test.ts") continue;
      const content = readFileSync(file, "utf8");
      const leaks = scanTextForLeaks(
        content,
        process.env.HOME,
        process.env.USER,
      );
      if (leaks.length > 0) {
        findings.push({ file: basename(file), leaks });
      }
    }
    expect(findings).toEqual([]);
  });
});
