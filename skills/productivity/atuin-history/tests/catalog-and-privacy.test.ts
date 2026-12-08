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

type PrivacyRule =
  | { readonly kind: "literal"; readonly token: string }
  | {
      readonly kind: "pattern";
      readonly label: string;
      readonly pattern: RegExp;
    };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function usernameIdentityRules(username: string): readonly PrivacyRule[] {
  const escaped = escapeRegExp(username);
  const pathBoundary = `(?=$|[\\s"'\`),;:])`;
  const leadingBoundary = `(?:^|[\\s"'\`=(,:<])`;
  return [
    {
      kind: "pattern",
      label: `/${username}`,
      pattern: new RegExp(`/${escaped}(?:/|${pathBoundary})`),
    },
    {
      kind: "pattern",
      label: `~${username}`,
      pattern: new RegExp(`${leadingBoundary}~${escaped}(?:/|${pathBoundary})`),
    },
    {
      kind: "pattern",
      label: `${username}@`,
      pattern: new RegExp(`${leadingBoundary}${escaped}@`),
    },
  ];
}

function forbiddenPrivacyTokens(
  options: { readonly home?: string; readonly username?: string } = {},
): readonly PrivacyRule[] {
  const rules: PrivacyRule[] = [
    { kind: "literal", token: ["", "Users", ""].join("/") },
    { kind: "literal", token: ["", "home", ""].join("/") },
    { kind: "literal", token: ["", "private", "var", ""].join("/") },
    { kind: "literal", token: ["", "var", "folders", ""].join("/") },
  ];
  const home = options.home ?? homedir();
  if (home.length > 1) {
    rules.push({ kind: "literal", token: home });
  }
  const username = options.username ?? userInfo().username;
  if (username.length > 0) {
    rules.push(...usernameIdentityRules(username));
  }
  return rules;
}

function matchPrivacyRule(text: string, rule: PrivacyRule): string | undefined {
  switch (rule.kind) {
    case "literal": {
      return text.includes(rule.token) ? rule.token : undefined;
    }
    case "pattern": {
      return rule.pattern.test(text) ? rule.label : undefined;
    }
    default: {
      const unhandled: never = rule;
      return unhandled;
    }
  }
}

function scanFolderForPrivacyHits(
  rootDir: string,
  rules: readonly PrivacyRule[],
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
    for (const rule of rules) {
      const matched = matchPrivacyRule(text, rule);
      if (matched !== undefined) {
        hits.push(`${rel} contains ${matched}`);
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
    expect(skillMarkdown).toContain(
      "Use `recent` first. Run `doctor` once when a read refuses.",
    );
    expect(skillMarkdown).toContain("Privacy boundary:");
    expect(skillMarkdown).toContain("`atuin mcp` is Atuin's unredacted route");
    expect(skillMarkdown).toContain(
      "| Start of task | `recent --scope workspace` |",
    );
    expect(skillMarkdown).toContain(
      "| Debugging | `recent --scope workspace --failed`; `search --scope workspace -- <program>` |",
    );
    expect(skillMarkdown).toContain(
      "| Review | `recent --author agent --scope workspace --after <task start>` |",
    );
    expect(skillMarkdown).toContain(
      "| Handoff | The review read (repeated runs kept) |",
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
    expect(scan.fileCount).toBe(32);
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

  test("username matching ignores prose or package tokens like devDependencies and test", () => {
    const scratch = testFolder("skills-atuin-fix2-username-clean-");
    try {
      writeFileSync(
        join(scratch, "package.json"),
        '{"devDependencies": {}, "scripts": {"test": "test-run tests"}}\n',
        "utf8",
      );
      for (const username of ["dev", "test"]) {
        const scan = scanFolderForPrivacyHits(
          scratch,
          forbiddenPrivacyTokens({ home: "", username }),
        );
        expect(scan.hits).toEqual([]);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("username matching catches identity-bearing paths, tilde refs, and user@host", () => {
    const cases = [
      {
        username: "dev",
        content: `const p = "${["", "Users", "dev", "project"].join("/")}";\n`,
      },
      {
        username: "test",
        content: `const p = "${["", "home", "test", "file"].join("/")}";\n`,
      },
      {
        username: "dev",
        content: `const p = "${["", "srv", "dev", "work"].join("/")}";\n`,
      },
      {
        username: "test",
        content: `const p = "${["", "opt", "test"].join("/")}";\n`,
      },
      {
        username: "dev",
        content: `const ref = "${["~", "dev", "/project"].join("")}";\n`,
      },
      {
        username: "test",
        content: `const host = "${["test", "@", "workstation.local"].join("")}";\n`,
      },
    ] as const;

    for (const item of cases) {
      const scratch = testFolder("skills-atuin-fix2-username-hit-");
      try {
        writeFileSync(join(scratch, "sample.ts"), item.content, "utf8");
        const scan = scanFolderForPrivacyHits(
          scratch,
          forbiddenPrivacyTokens({ home: "", username: item.username }),
        );
        expect(scan.hits.length).toBeGreaterThan(0);
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    }
  });
});
