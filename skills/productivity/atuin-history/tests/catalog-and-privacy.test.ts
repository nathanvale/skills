import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, userInfo } from "node:os";
import { join, relative, resolve } from "node:path";
import { repositoryRoot, testFolder } from "@repo/test-support";

function collectPackageFiles(rootDir: string): string[] {
  const files: string[] = [];
  const skipNames = new Set([
    "node_modules",
    ".coverage",
    ".turbo",
    ".test-results",
  ]);
  const walk = (currentDir: string): void => {
    for (const name of readdirSync(currentDir)) {
      if (skipNames.has(name)) continue;
      const fullPath = join(currentDir, name);
      const stats = statSync(fullPath);
      if (stats.isDirectory()) {
        walk(fullPath);
      } else if (stats.isFile()) {
        files.push(fullPath);
      }
    }
  };
  walk(rootDir);
  return files.sort();
}

function forbiddenPrivacyTokens(): readonly string[] {
  const tokens: string[] = [
    ["", "Users", ""].join("/"),
    ["", "home", ""].join("/"),
    ["", "private", "var", ""].join("/"),
    ["", "var", "folders", ""].join("/"),
  ];
  const home = homedir();
  if (home.length > 1) {
    tokens.push(home);
  }
  const username = userInfo().username;
  const genericWords = new Set(["agent", "user", "root", "runner", "unknown"]);
  if (username.length > 0 && !genericWords.has(username)) {
    tokens.push(username);
  } else if (username.length > 0) {
    tokens.push(["", username, ""].join("/"));
  }
  return tokens;
}

function scanFolderForPrivacyHits(
  rootDir: string,
  tokens: readonly string[],
): {
  readonly fileCount: number;
  readonly files: readonly string[];
  readonly hits: readonly string[];
} {
  const files = collectPackageFiles(rootDir);
  const relativeFiles: string[] = [];
  const hits: string[] = [];
  for (const filePath of files) {
    const text = readFileSync(filePath, "utf8");
    const rel = relative(rootDir, filePath);
    relativeFiles.push(rel);
    for (const token of tokens) {
      if (text.includes(token)) {
        hits.push(`${rel} contains ${token}`);
      }
    }
  }
  return { fileCount: files.length, files: relativeFiles, hits };
}

describe("A10: manifests, READMEs, SKILL.md, and privacy scan", () => {
  test("manifests and READMEs list atuin-history and SKILL.md holds required sections", () => {
    const root = repositoryRoot();
    const claudePlugin: unknown = JSON.parse(
      readFileSync(join(root, ".claude-plugin", "plugin.json"), "utf8"),
    );
    const rootPlugin: unknown = JSON.parse(
      readFileSync(join(root, "plugin.json"), "utf8"),
    );
    const rootPackage: unknown = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    );
    const rootReadme = readFileSync(join(root, "README.md"), "utf8");
    const bucketReadme = readFileSync(
      join(root, "skills", "productivity", "README.md"),
      "utf8",
    );
    const skillMarkdown = readFileSync(
      join(root, "skills", "productivity", "atuin-history", "SKILL.md"),
      "utf8",
    );

    const claudeSkills: unknown =
      typeof claudePlugin === "object" && claudePlugin !== null
        ? Reflect.get(claudePlugin, "skills")
        : null;
    const pluginSkills: unknown =
      typeof rootPlugin === "object" && rootPlugin !== null
        ? Reflect.get(rootPlugin, "skills")
        : null;
    const piSection: unknown =
      typeof rootPackage === "object" && rootPackage !== null
        ? Reflect.get(rootPackage, "pi")
        : null;
    const piSkills: unknown =
      typeof piSection === "object" && piSection !== null
        ? Reflect.get(piSection, "skills")
        : null;

    const skillEntry = "./skills/productivity/atuin-history";
    expect(
      Array.isArray(claudeSkills) && claudeSkills.includes(skillEntry),
    ).toBe(true);
    expect(
      Array.isArray(pluginSkills) && pluginSkills.includes(skillEntry),
    ).toBe(true);
    expect(Array.isArray(piSkills) && piSkills.includes(skillEntry)).toBe(true);
    expect(rootReadme).toContain("atuin-history");
    expect(bucketReadme).toContain("atuin-history");

    expect(skillMarkdown).toContain("bun --no-env-file");
    expect(skillMarkdown).toContain("atuin mcp");
    expect(skillMarkdown).toContain("recent --scope workspace");
    expect(skillMarkdown).toContain("recent --scope workspace --failed");
    expect(skillMarkdown).toContain("search --scope workspace -- <program>");
    expect(skillMarkdown).toContain(
      "recent --author agent --scope workspace --after <task start>",
    );
  });

  test("whole-package privacy scan (including dist/) finds no host paths or runner identity", () => {
    const packageRoot = resolve(import.meta.dir, "..");
    const distFile = join(packageRoot, "dist", "cli.mjs");
    expect(existsSync(distFile)).toBe(true);

    const scan = scanFolderForPrivacyHits(
      packageRoot,
      forbiddenPrivacyTokens(),
    );
    expect(scan.fileCount).toBe(16);
    expect(scan.files).toContain("dist/cli.mjs");
    expect(scan.files).toContain("src/main.ts");
    expect(scan.files).toContain("SKILL.md");
    expect(scan.files).toContain("mise.toml");
    expect(scan.hits).toEqual([]);
  });

  test("negative control: privacy scan catches a planted personal path", () => {
    const scratch = testFolder("skills-atuin-t1-privacy-");
    try {
      mkdirSync(join(scratch, "dist"), { recursive: true });
      const planted = ["", "Users", "example", "project"].join("/");
      writeFileSync(
        join(scratch, "dist", "cli.mjs"),
        `const p = "${planted}";\n`,
        "utf8",
      );
      const scan = scanFolderForPrivacyHits(scratch, forbiddenPrivacyTokens());
      expect(scan.fileCount).toBe(1);
      expect(scan.hits.length).toBeGreaterThan(0);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("privacy scan ignores .test-results from prior CI JUnit runs", () => {
    const scratch = testFolder("skills-atuin-fix2-test-results-");
    try {
      mkdirSync(join(scratch, "src"), { recursive: true });
      mkdirSync(join(scratch, ".test-results"), { recursive: true });
      writeFileSync(join(scratch, "src", "main.ts"), "export {};\n", "utf8");
      writeFileSync(
        join(scratch, ".test-results", "junit.xml"),
        "<testsuites></testsuites>\n",
        "utf8",
      );
      const scan = scanFolderForPrivacyHits(scratch, forbiddenPrivacyTokens());
      expect(scan.fileCount).toBe(1);
      expect(scan.files).toEqual(["src/main.ts"]);
      expect(scan.hits).toEqual([]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
