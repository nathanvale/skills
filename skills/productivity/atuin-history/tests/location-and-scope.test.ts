import { describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classifyLocation } from "../src/history/rules.ts";
import {
  createFakeAtuinHarness,
  makeFixtureEntry,
  parseEnvelope,
} from "./support/fake-atuin.ts";

function extractLocations(data: unknown): readonly string[] {
  if (typeof data !== "object" || data === null) {
    throw new Error("Expected envelope data object.");
  }
  const entries: unknown = Reflect.get(data, "entries");
  if (!Array.isArray(entries)) {
    throw new Error("Expected entries array in envelope data.");
  }
  const locations: string[] = [];
  for (const item of entries) {
    const entry: unknown = item;
    if (typeof entry !== "object" || entry === null) {
      throw new Error("Expected entry object.");
    }
    const location: unknown = Reflect.get(entry, "location");
    if (typeof location !== "string") {
      throw new Error("Expected string location on entry.");
    }
    locations.push(location);
  }
  return locations;
}

describe("A11: scope forwarding and path-free location classification", () => {
  const scopes = [
    "global",
    "host",
    "workspace",
    "directory",
    "session",
  ] as const;

  test.each(scopes)(
    "--scope %s forwards to --filter-mode %s on recent and search",
    (scope) => {
      const harness = createFakeAtuinHarness({
        requireSession: true,
        entries: [makeFixtureEntry()],
      });
      try {
        const envOverrides = {
          ATUIN_SESSION: "01900000-0000-7000-8000-000000000888",
        };
        const recentRun = harness.runBundle(
          ["recent", "--scope", scope, "--json"],
          { envOverrides },
        );
        expect(recentRun.exitCode).toBe(0);

        const searchRun = harness.runBundle(
          ["search", "--scope", scope, "--json", "--", "git"],
          { envOverrides },
        );
        expect(searchRun.exitCode).toBe(0);

        const logs = harness.readLogs();
        expect(logs).toHaveLength(2);
        const recentFilterIdx = logs[0]?.argv.indexOf("--filter-mode") ?? -1;
        const searchFilterIdx = logs[1]?.argv.indexOf("--filter-mode") ?? -1;
        expect(logs[0]?.argv[recentFilterIdx + 1]).toBe(scope);
        expect(logs[1]?.argv[searchFilterIdx + 1]).toBe(scope);
      } finally {
        harness.cleanup();
      }
    },
  );

  test("classifies directory, workspace, sibling prefix, outside, symlinked realpath, and absent cwd in a .git workspace", () => {
    const harness = createFakeAtuinHarness({ requireSession: true });
    try {
      const realBase = join(harness.root, "private-base");
      const repoRoot = join(realBase, "app");
      const subDir = join(repoRoot, "packages", "cli");
      const siblingRepo = join(realBase, "app2", "packages", "cli");
      const outsideDir = join(harness.root, "outside");
      const linkParent = join(harness.root, "alias-base");
      const symlinkToRepo = join(linkParent, "app");
      const symlinkSubDir = join(symlinkToRepo, "packages", "cli");

      mkdirSync(join(repoRoot, ".git"), { recursive: true });
      mkdirSync(subDir, { recursive: true });
      mkdirSync(siblingRepo, { recursive: true });
      mkdirSync(outsideDir, { recursive: true });
      mkdirSync(linkParent, { recursive: true });
      symlinkSync(repoRoot, symlinkToRepo);

      const realSubDir = realpathSync(subDir);

      harness.setScenario({
        requireSession: true,
        entries: [
          makeFixtureEntry({ id: "1", cwd: symlinkSubDir }),
          makeFixtureEntry({ id: "2", cwd: realSubDir }),
          makeFixtureEntry({ id: "3", cwd: repoRoot }),
          makeFixtureEntry({ id: "4", cwd: join(repoRoot, "packages", "lib") }),
          makeFixtureEntry({ id: "5", cwd: siblingRepo }),
          makeFixtureEntry({ id: "6", cwd: outsideDir }),
          makeFixtureEntry({ id: "7", cwd: "" }),
        ],
      });

      const run = harness.runBundle(["recent", "--json"], {
        cwd: symlinkSubDir,
        envOverrides: { PWD: symlinkSubDir },
      });
      expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });

      const envelope = parseEnvelope(run.stdout);
      expect(extractLocations(envelope.data)).toEqual([
        "directory",
        "directory",
        "workspace",
        "workspace",
        "elsewhere",
        "elsewhere",
        "unknown",
      ]);

      expect(run.stdout).not.toContain(repoRoot);
      expect(run.stdout).not.toContain(symlinkSubDir);
      expect(run.stdout).not.toContain(outsideDir);
    } finally {
      harness.cleanup();
    }
  });

  test("recognizes .jj workspace marker alone and .git worktree file", () => {
    const harness = createFakeAtuinHarness({ requireSession: true });
    try {
      const jjRoot = join(harness.root, "jj-workspace");
      const jjSub = join(jjRoot, "src");
      const jjOther = join(jjRoot, "tests");
      mkdirSync(join(jjRoot, ".jj"), { recursive: true });
      mkdirSync(jjSub, { recursive: true });
      mkdirSync(jjOther, { recursive: true });

      harness.setScenario({
        requireSession: true,
        entries: [
          makeFixtureEntry({ id: "1", cwd: jjSub }),
          makeFixtureEntry({ id: "2", cwd: jjOther }),
          makeFixtureEntry({
            id: "3",
            cwd: join(harness.root, "jj-workspace2"),
          }),
        ],
      });

      const jjRun = harness.runBundle(["recent", "--json"], { cwd: jjSub });
      expect(jjRun.exitCode).toBe(0);
      expect(extractLocations(parseEnvelope(jjRun.stdout).data)).toEqual([
        "directory",
        "workspace",
        "elsewhere",
      ]);

      const wtRoot = join(harness.root, "git-worktree");
      const wtSub = join(wtRoot, "pkg");
      mkdirSync(wtSub, { recursive: true });
      writeFileSync(join(wtRoot, ".git"), "gitdir: /somewhere/else\n", "utf8");

      harness.setScenario({
        requireSession: true,
        entries: [
          makeFixtureEntry({ id: "1", cwd: wtSub }),
          makeFixtureEntry({ id: "2", cwd: wtRoot }),
        ],
      });

      const wtRun = harness.runBundle(["search", "--json", "--", "git"], {
        cwd: wtSub,
      });
      expect(wtRun.exitCode).toBe(0);
      expect(extractLocations(parseEnvelope(wtRun.stdout).data)).toEqual([
        "directory",
        "workspace",
      ]);
    } finally {
      harness.cleanup();
    }
  });

  test("pure classifyLocation handles /private spellings, trailing slashes, sibling prefixes, and absent cwd", () => {
    const givenRoot = ["", "var", "folders", "aa", "app"].join("/");
    const realRoot = ["", "private", "var", "folders", "aa", "app"].join("/");
    const givenCwd = `${givenRoot}/sub`;
    const realCwd = `${realRoot}/sub`;
    const siblingSub = `${givenRoot}2/sub`;
    const context = {
      cwdSpellings: [givenCwd, realCwd],
      workspaceRootSpellings: [givenRoot, realRoot],
    } as const;

    expect(classifyLocation(givenCwd, context)).toBe("directory");
    expect(classifyLocation(`${realCwd}/`, context)).toBe("directory");
    expect(classifyLocation(givenRoot, context)).toBe("workspace");
    expect(classifyLocation(`${realRoot}/other`, context)).toBe("workspace");
    expect(classifyLocation(siblingSub, context)).toBe("elsewhere");
    expect(classifyLocation("/workspace/unrelated", context)).toBe("elsewhere");
    expect(classifyLocation("", context)).toBe("unknown");
    expect(classifyLocation(null, context)).toBe("unknown");
    expect(classifyLocation(undefined, context)).toBe("unknown");
  });
});
