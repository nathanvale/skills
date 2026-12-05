import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import type { RecordingOverride, StateRoot } from "../src/host.ts";
import {
  baseFrom,
  recordingFrom,
  repositoryAt,
  resolveStateRoot,
  sessionFrom,
} from "../src/host.ts";

describe("resolveStateRoot", () => {
  const base = testFolder("state-root-");
  rmSync(base, { recursive: true, force: true });
  const at = (...parts: readonly string[]): string => join(base, ...parts);
  const cases: readonly (readonly [
    string,
    Readonly<Record<string, string>>,
    StateRoot,
  ])[] = [
    [
      "an absolute NATHANVALE_SKILLS_STATE_HOME wins over the rest",
      {
        NATHANVALE_SKILLS_STATE_HOME: at("state", "skills"),
        XDG_STATE_HOME: at("xdg"),
        HOME: at("home"),
      },
      {
        ok: true,
        root: at("state", "skills"),
        source: "NATHANVALE_SKILLS_STATE_HOME",
      },
    ],
    [
      "a relative NATHANVALE_SKILLS_STATE_HOME is refused, not skipped",
      { NATHANVALE_SKILLS_STATE_HOME: "state", HOME: at("home") },
      {
        ok: false,
        variable: "NATHANVALE_SKILLS_STATE_HOME",
        detail:
          "NATHANVALE_SKILLS_STATE_HOME is state, which is not an absolute path.",
      },
    ],
    [
      "an empty NATHANVALE_SKILLS_STATE_HOME falls through to XDG_STATE_HOME",
      {
        NATHANVALE_SKILLS_STATE_HOME: "",
        XDG_STATE_HOME: at("xdg"),
        HOME: at("h"),
      },
      {
        ok: true,
        root: at("xdg", "nathanvale-skills"),
        source: "XDG_STATE_HOME",
      },
    ],
    [
      "a relative XDG_STATE_HOME falls through to HOME",
      { XDG_STATE_HOME: "xdg", HOME: at("home") },
      {
        ok: true,
        root: at("home", ".local", "state", "nathanvale-skills"),
        source: "HOME",
      },
    ],
    [
      "no absolute folder at all is refused naming HOME",
      { HOME: "home" },
      {
        ok: false,
        variable: "HOME",
        detail:
          "HOME is unset or relative, and neither NATHANVALE_SKILLS_STATE_HOME nor XDG_STATE_HOME is an absolute path.",
      },
    ],
  ];

  test.each(cases)("%s", (_name, env, expected) => {
    expect(resolveStateRoot(env)).toEqual(expected);
  });
});

describe("recordingFrom", () => {
  const cases: readonly (readonly [
    string,
    Readonly<Record<string, string>>,
    RecordingOverride,
  ])[] = [
    ["absent variable is unset", {}, { kind: "unset" }],
    [
      "empty variable is unset",
      { NATHANVALE_SKILLS_RECORDING: "" },
      { kind: "unset" },
    ],
    ["on is on", { NATHANVALE_SKILLS_RECORDING: "on" }, { kind: "on" }],
    ["off is off", { NATHANVALE_SKILLS_RECORDING: "off" }, { kind: "off" }],
    [
      "other value is invalid with its raw text",
      { NATHANVALE_SKILLS_RECORDING: "ON" },
      { kind: "invalid", raw: "ON" },
    ],
  ];

  test.each(cases)("%s", (_name, env, expected) => {
    expect(recordingFrom(env)).toEqual(expected);
  });
});

describe("sessionFrom", () => {
  test("reads CLAUDE_CODE_SESSION_ID as a known session", () => {
    expect(
      sessionFrom({ CLAUDE_CODE_SESSION_ID: "3f2a-session" }),
    ).toMatchObject({ kind: "known", id: { value: "3f2a-session" } });
  });

  test.each([
    ["absent", {}],
    ["empty", { CLAUDE_CODE_SESSION_ID: "" }],
    ["with a space", { CLAUDE_CODE_SESSION_ID: "two words" }],
  ])("an %s session variable is an unknown session", (_name, env) => {
    expect(sessionFrom(env)).toEqual({ kind: "unknown" });
  });
});

describe("baseFrom", () => {
  test.each([
    ["absent variable is null", {}, null],
    ["empty variable is null", { NATHANVALE_SKILLS_BASE: "" }, null],
    [
      "non-empty variable is returned",
      { NATHANVALE_SKILLS_BASE: "abcdef1234" },
      "abcdef1234",
    ],
  ])("%s", (_name, env, expected) => {
    expect(baseFrom(env)).toBe(expected);
  });
});

describe("repositoryAt", () => {
  function inFolder<T>(run: (folder: string) => T): T {
    const folder = testFolder("repository-");
    try {
      return run(folder);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  function config(url: string): string {
    return `[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://github.com/other/fork.git\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "main"]\n\tremote = origin\n`;
  }

  test.each([
    ["an SSH origin", "git@github.com:example/widgets.git"],
    ["an HTTPS origin", "https://github.com/example/widgets.git"],
    ["an HTTPS origin without .git", "https://github.com/example/widgets"],
  ])("reads %s from a nested folder as owner/name", (_name, url) => {
    inFolder((folder) => {
      mkdirSync(join(folder, ".git"));
      mkdirSync(join(folder, "deep", "er"), { recursive: true });
      writeFileSync(join(folder, ".git", "config"), config(url));
      expect(repositoryAt(join(folder, "deep", "er"))).toMatchObject({
        kind: "known",
        id: { value: "example/widgets" },
      });
    });
  });

  test("follows a linked worktree's .git file to the common folder's config", () => {
    inFolder((folder) => {
      const common = join(folder, "main", ".git");
      mkdirSync(join(common, "worktrees", "feature"), { recursive: true });
      writeFileSync(
        join(common, "config"),
        config("git@github.com:example/widgets.git"),
      );
      writeFileSync(
        join(common, "worktrees", "feature", "commondir"),
        "../..\n",
      );
      const worktree = join(folder, "feature");
      mkdirSync(worktree);
      writeFileSync(
        join(worktree, ".git"),
        `gitdir: ${join(common, "worktrees", "feature")}\n`,
      );
      expect(repositoryAt(worktree)).toMatchObject({
        kind: "known",
        id: { value: "example/widgets" },
      });
    });
  });

  test.each([
    ["no git folder", () => undefined],
    [
      "a config with no origin",
      (folder: string) => {
        mkdirSync(join(folder, ".git"));
        writeFileSync(
          join(folder, ".git", "config"),
          "[core]\n\tbare = false\n",
        );
      },
    ],
    [
      "an origin that is a local path",
      (folder: string) => {
        mkdirSync(join(folder, ".git"));
        writeFileSync(join(folder, ".git", "config"), config("/srv/repo"));
      },
    ],
    [
      "an SSH origin with a nested namespace",
      (folder: string) => {
        mkdirSync(join(folder, ".git"));
        writeFileSync(
          join(folder, ".git", "config"),
          config("git@gitlab.com:team-a/platform/widgets.git"),
        );
      },
    ],
    [
      "an HTTPS origin with a nested namespace",
      (folder: string) => {
        mkdirSync(join(folder, ".git"));
        writeFileSync(
          join(folder, ".git", "config"),
          config("https://gitlab.com/team-b/platform/widgets.git"),
        );
      },
    ],
  ])("%s is an unknown repository", (_name, plant) => {
    inFolder((folder) => {
      const project = join(folder, "project");
      mkdirSync(project);
      plant(project);
      expect(repositoryAt(project)).toEqual({ kind: "unknown" });
    });
  });
});
