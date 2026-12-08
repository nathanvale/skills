import { describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProgramsCapability } from "agent-cli-kernel";
import { createAtuinHistoryCli } from "../src/cli.ts";
import { readHistory } from "../src/history/read.ts";
import { parseNdjsonEntries } from "../src/history/rules.ts";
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

  test("classifies symlinked entry.cwd without PWD when running from realSub or aliasSub", () => {
    const harness = createFakeAtuinHarness({ requireSession: true });
    try {
      const realBase = join(harness.root, "private-base");
      const realRepo = join(realBase, "app");
      const realSub = join(realRepo, "packages", "cli");
      const aliasBase = join(harness.root, "alias-base");
      const aliasRepo = join(aliasBase, "app");
      const aliasSub = join(aliasRepo, "packages", "cli");

      mkdirSync(join(realRepo, ".git"), { recursive: true });
      mkdirSync(realSub, { recursive: true });
      mkdirSync(aliasBase, { recursive: true });
      symlinkSync(realRepo, aliasRepo);

      harness.setScenario({
        requireSession: true,
        entries: [
          makeFixtureEntry({ id: "1", cwd: aliasSub }),
          makeFixtureEntry({ id: "2", cwd: aliasRepo }),
          makeFixtureEntry({
            id: "3",
            cwd: join(aliasRepo, "packages", "lib"),
          }),
        ],
      });

      const fromRealRun = harness.runBundle(["recent", "--json"], {
        cwd: realSub,
      });
      expect({
        exitCode: fromRealRun.exitCode,
        stderr: fromRealRun.stderr,
      }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(extractLocations(parseEnvelope(fromRealRun.stdout).data)).toEqual([
        "directory",
        "workspace",
        "workspace",
      ]);

      const fromAliasRun = harness.runBundle(["recent", "--json"], {
        cwd: aliasSub,
      });
      expect({
        exitCode: fromAliasRun.exitCode,
        stderr: fromAliasRun.stderr,
      }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(extractLocations(parseEnvelope(fromAliasRun.stdout).data)).toEqual(
        ["directory", "workspace", "workspace"],
      );
    } finally {
      harness.cleanup();
    }
  });

  test("checks realCwd workspace root even when an outer .git exists above a symlink", async () => {
    const harness = createFakeAtuinHarness({ requireSession: true });
    try {
      const outerRepo = join(harness.root, "outer-repo");
      const linkParent = join(outerRepo, "links");
      const realTargetRepo = join(harness.root, "real-target-repo");
      const realTargetSub = join(realTargetRepo, "packages", "cli");
      const realTargetSibling = join(realTargetRepo, "packages", "lib");
      const symlinkSub = join(linkParent, "cli");

      mkdirSync(join(outerRepo, ".git"), { recursive: true });
      mkdirSync(linkParent, { recursive: true });
      mkdirSync(join(realTargetRepo, ".git"), { recursive: true });
      mkdirSync(realTargetSub, { recursive: true });
      mkdirSync(realTargetSibling, { recursive: true });
      symlinkSync(realTargetSub, symlinkSub);

      const ndjson = `${[
        makeFixtureEntry({ id: "1", cwd: realTargetSub }),
        makeFixtureEntry({ id: "2", cwd: realTargetSibling }),
        makeFixtureEntry({ id: "3", cwd: join(harness.root, "outside") }),
      ]
        .map((entry) => JSON.stringify(entry))
        .join("\n")}\n`;

      const stubPrograms: Pick<ProgramsCapability, "inspect"> = {
        inspect: () =>
          Promise.resolve({
            exitCode: 0,
            terminationConfirmed: true,
            stdout: ndjson,
            stderr: "",
            outputTruncated: false,
          }),
      };

      const runtime = createAtuinHistoryCli({
        env: harness.closedEnv(),
        cwd: symlinkSub,
        execArgv: ["--no-env-file"],
        now: () => new Date("2026-12-08T00:00:00.000Z"),
        pinFile: "/workspace/mise.toml",
        latestReleaseUrl: "https://example.invalid/latest",
        deadlines: { atuin: 1_000, lookup: 5_000 },
      });

      const outcome = await readHistory(
        { kind: "recent", limit: 5 },
        {
          programs: stubPrograms,
          boundary: runtime.contract.boundary,
          env: harness.closedEnv(),
          cwd: symlinkSub,
          execArgv: ["--no-env-file"],
          deadlines: { atuin: 1_000 },
        },
      );
      expect(outcome.ok).toBe(true);
      if (outcome.ok) {
        expect(outcome.entries.map((entry) => entry.location)).toEqual([
          "directory",
          "workspace",
          "elsewhere",
        ]);
      }
    } finally {
      harness.cleanup();
    }
  });

  test("recognizes .jj workspace marker alone", () => {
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
    } finally {
      harness.cleanup();
    }
  });

  test("recognizes .git worktree file as workspace marker", () => {
    const harness = createFakeAtuinHarness({ requireSession: true });
    try {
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

  test("normalizes POSIX path segments (.., ., //) and relative cwds via parseNdjsonEntries", () => {
    const repoRoot = ["", "var", "folders", "aa", "app"].join("/");
    const realRoot = ["", "private", "var", "folders", "aa", "app"].join("/");
    const subDir = `${repoRoot}/packages/cli`;
    const realSubDir = `${realRoot}/packages/cli`;
    const context = {
      cwdSpellings: [subDir, realSubDir],
      workspaceRootSpellings: [repoRoot, realRoot],
    } as const;

    const cases = [
      { cwd: subDir, expected: "directory" },
      { cwd: `${realSubDir}/`, expected: "directory" },
      { cwd: `${subDir}/.`, expected: "directory" },
      { cwd: `${repoRoot}//packages/cli`, expected: "directory" },
      { cwd: `${subDir}/../cli`, expected: "directory" },
      { cwd: `${subDir}/nested`, expected: "workspace" },
      { cwd: repoRoot, expected: "workspace" },
      { cwd: `${realRoot}/other`, expected: "workspace" },
      { cwd: `${repoRoot}/../app2/packages/cli`, expected: "elsewhere" },
      { cwd: `${repoRoot}2/packages/cli`, expected: "elsewhere" },
      { cwd: "packages/cli", expected: "elsewhere" },
      { cwd: "/workspace/unrelated", expected: "elsewhere" },
      { cwd: "", expected: "unknown" },
      { cwd: null, expected: "unknown" },
      { cwd: undefined, expected: "unknown" },
    ] as const;

    const ndjson = `${cases
      .map((item, index) =>
        JSON.stringify({
          id: String(index),
          timestamp: "2026-12-08T00:00:00Z",
          command: "git status",
          exit: 0,
          duration_ns: 1_000_000,
          author_kind: "user",
          shell: "zsh",
          ...(item.cwd === undefined ? {} : { cwd: item.cwd }),
        }),
      )
      .join("\n")}\n`;

    const parsed = parseNdjsonEntries(ndjson, context);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.entries.map((entry) => entry.location)).toEqual(
        cases.map((item) => item.expected),
      );
    }
  });
});
