import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  COORDINATOR_FOLDER,
  ROSTER_LINE,
  SESSION_ID,
  compactInput,
  copiedPluginLauncher,
  defaultStateFolderSegments,
  expectRegroundText,
  expectSilence,
  handWrittenDefaultStateFolder,
  handWrittenGenericRegroundTextOracle,
  handWrittenNamedRegroundTextOracle,
  handWrittenSuperCoordinatorRegroundTextOracle,
  homeWithRoster,
  launcher,
  launcherFolder,
  launcherName,
  makeDirectory,
  rosterFolderIn,
  runHook,
  stateFolderLengthLimit,
  stateFolderOfLength,
  systemShell,
  transcriptPath,
  useRegroundFolders,
  writeStateRoster,
} from "./support/reground-hook";

useRegroundFolders();

describe("coordinator reground hook public process", () => {
  test("regrounds a rostered coordinator by its folder name", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);

    expectRegroundText(
      runHook(compactInput(), { HOME: home }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("tells the super-coordinator folder to write STATE.md instead of messaging itself", () => {
    const { home, stateFolder } = homeWithRoster("super-coordinator\n");

    expectRegroundText(
      runHook(compactInput(), { HOME: home }),
      handWrittenSuperCoordinatorRegroundTextOracle(stateFolder),
    );
  });

  test("keeps the Super Coordinator message for a folder that only starts with super-coordinator", () => {
    const { home, stateFolder } = homeWithRoster("super-coordinator-2\n");

    expectRegroundText(
      runHook(compactInput(), { HOME: home }),
      handWrittenNamedRegroundTextOracle(stateFolder, "super-coordinator-2"),
    );
  });

  test("uses the generic wording for an empty roster entry", () => {
    const { home, stateFolder } = homeWithRoster("");

    expectRegroundText(
      runHook(compactInput(), { HOME: home }),
      handWrittenGenericRegroundTextOracle(stateFolder),
    );
  });

  test("keeps the line under the byte limit for the longest folder name", () => {
    const longestFolder = `a${"b".repeat(63)}`;
    const { home, stateFolder } = homeWithRoster(`${longestFolder}\n`);

    expectRegroundText(
      runHook(compactInput(), { HOME: home }),
      handWrittenNamedRegroundTextOracle(stateFolder, longestFolder),
    );
  });

  test.each([
    { label: "a traversal", first: "../x" },
    { label: "spaces and capitals", first: "Bad Name" },
    { label: "a leading hyphen", first: "-rf" },
    { label: "a slash", first: "example-state/other" },
  ])("refuses a folder name with $label and never echoes it", ({ first }) => {
    const { home, stateFolder } = homeWithRoster(`${first}\n`);

    const result = runHook(compactInput(), { HOME: home });

    expectRegroundText(
      result,
      handWrittenGenericRegroundTextOracle(stateFolder),
    );
    expect(result.stdout).not.toContain(first);
  });

  test("reads only the first line of a long roster entry", () => {
    const tail = "NEVER-ECHO-THIS".repeat(40);
    const { home, stateFolder } = homeWithRoster(
      `${COORDINATOR_FOLDER}\n${tail}\n`,
    );

    const result = runHook(compactInput(), { HOME: home });

    expectRegroundText(result, handWrittenNamedRegroundTextOracle(stateFolder));
    expect(result.stdout).not.toContain("NEVER-ECHO-THIS");
  });

  test("works when run by bare file name from its own folder", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);

    expectRegroundText(
      runHook(compactInput(), { HOME: home }, launcherFolder, [
        systemShell,
        launcherName,
      ]),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("stays silent for a session that is not on the roster", () => {
    const { home } = homeWithRoster(ROSTER_LINE, "some-other-session");

    expectSilence(runHook(compactInput(), { HOME: home }));
  });

  test("stays silent when the roster folder does not exist", () => {
    expectSilence(runHook(compactInput(), { HOME: makeDirectory() }));
  });

  test.each(["startup", "resume", "clear", "fork"])(
    "stays silent for the %s session source",
    (source) => {
      const { home } = homeWithRoster(ROSTER_LINE);

      expectSilence(runHook(compactInput({ source }), { HOME: home }));
    },
  );

  test("stays silent for another hook event", () => {
    const { home } = homeWithRoster(ROSTER_LINE);

    expectSilence(
      runHook(compactInput({ hook_event_name: "SessionEnd" }), { HOME: home }),
    );
  });

  test("stays silent for a subagent identified by agent_id", () => {
    const { home } = homeWithRoster(ROSTER_LINE);

    expectSilence(
      runHook(compactInput({ agent_id: "agent_01abc" }), { HOME: home }),
    );
  });

  test("stays silent for a subagent identified by its transcript path", () => {
    const { home } = homeWithRoster(ROSTER_LINE);

    expectSilence(
      runHook(
        compactInput({
          transcript_path: transcriptPath("subagents", `${SESSION_ID}.jsonl`),
        }),
        { HOME: home },
      ),
    );
  });

  test.each([
    { label: "empty stdin", input: "" },
    { label: "plain text", input: "not json" },
    { label: "a JSON array", input: '[{"source":"compact"}]' },
    { label: "a JSON string", input: '"compact"' },
    { label: "null", input: "null" },
  ])("stays silent for $label", ({ input }) => {
    const { home } = homeWithRoster(ROSTER_LINE);

    expectSilence(runHook(input, { HOME: home }));
  });

  test.each([
    { label: "a missing session_id", sessionId: undefined },
    { label: "a non-string session_id", sessionId: 7 },
    { label: "an empty session_id", sessionId: "" },
    { label: "a traversing session_id", sessionId: "../../etc/passwd" },
    { label: "a session_id with a dot", sessionId: "session.jsonl" },
    { label: "a session_id with a slash", sessionId: "a/b" },
  ])("stays silent for $label", ({ sessionId }) => {
    const { home } = homeWithRoster(ROSTER_LINE);

    expectSilence(
      runHook(compactInput({ session_id: sessionId }), { HOME: home }),
    );
  });

  test("stays silent when the roster entry is a directory", () => {
    const home = makeDirectory();
    mkdirSync(
      join(rosterFolderIn(handWrittenDefaultStateFolder(home)), SESSION_ID),
      { recursive: true },
    );

    expectSilence(runHook(compactInput(), { HOME: home }));
  });

  test("stays silent when the roster entry is a symlink to a file", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE, "real-entry");
    const roster = rosterFolderIn(stateFolder);
    symlinkSync(join(roster, "real-entry"), join(roster, SESSION_ID));

    expectSilence(runHook(compactInput(), { HOME: home }));
  });

  test("stays silent when HOME is unset", () => {
    expectSilence(runHook(compactInput(), {}));
  });

  test("stays silent when bun is absent from PATH", () => {
    const { home } = homeWithRoster(ROSTER_LINE);

    expectSilence(
      runHook(compactInput(), { HOME: home, PATH: makeDirectory() }),
    );
  });

  test("stays silent when the runtime exits non-zero", () => {
    const { home } = homeWithRoster(ROSTER_LINE);
    const fakePath = makeDirectory();
    writeFileSync(
      join(fakePath, "bun"),
      "#!/bin/sh\necho noise\necho boom >&2\nexit 1\n",
      { mode: 0o755 },
    );

    expectSilence(runHook(compactInput(), { HOME: home, PATH: fakePath }));
  });

  test("stays silent when the logic file is missing", () => {
    const { home } = homeWithRoster(ROSTER_LINE);
    const pluginRoot = makeDirectory();
    const copiedLauncherFolder = join(
      pluginRoot,
      "hooks",
      "coordinator",
      "reground",
    );
    mkdirSync(copiedLauncherFolder, { recursive: true });
    copyFileSync(launcher, join(copiedLauncherFolder, launcherName));

    expectSilence(
      runHook(compactInput(), { HOME: home }, process.cwd(), [
        systemShell,
        join(copiedLauncherFolder, launcherName),
      ]),
    );
  });
});

describe("coordinator reground hook state folder", () => {
  test("defaults to my-agent-dojo/agent-coordination under the HOME state folder", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);

    expect(stateFolder).toBe(
      join(home, ".local", "state", "my-agent-dojo", "agent-coordination"),
    );
    expectRegroundText(
      runHook(compactInput(), { HOME: home }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("uses my-agent-dojo/agent-coordination under an absolute XDG_STATE_HOME before HOME", () => {
    const { home } = homeWithRoster(ROSTER_LINE);
    const xdgStateHome = makeDirectory();
    const stateFolder = join(xdgStateHome, ...defaultStateFolderSegments);
    writeStateRoster(stateFolder);

    expectRegroundText(
      runHook(compactInput(), { HOME: home, XDG_STATE_HOME: xdgStateHome }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("stays silent for a roster entry in the HOME state folder without my-agent-dojo", () => {
    const home = makeDirectory();
    writeStateRoster(
      join(home, ".local", "state", ...defaultStateFolderSegments.slice(1)),
    );

    expectSilence(runHook(compactInput(), { HOME: home }));
  });

  test("falls back to HOME for a relative XDG_STATE_HOME", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);
    const { pluginRoot, copied } = copiedPluginLauncher();
    const project = makeDirectory();
    for (const base of [
      join(pluginRoot, "hooks", "coordinator", "reground"),
      project,
    ]) {
      writeStateRoster(
        join(base, "relative-state", ...defaultStateFolderSegments),
      );
    }

    expectRegroundText(
      runHook(
        compactInput(),
        { HOME: home, XDG_STATE_HOME: "relative-state" },
        project,
        [systemShell, copied],
      ),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("reads the state folder named by COORDINATION_STATE_DIR before XDG_STATE_HOME and HOME", () => {
    const { home } = homeWithRoster(ROSTER_LINE);
    const xdgStateHome = makeDirectory();
    writeStateRoster(join(xdgStateHome, ...defaultStateFolderSegments));
    const stateFolder = makeDirectory();
    writeStateRoster(stateFolder);

    expectRegroundText(
      runHook(compactInput(), {
        HOME: home,
        XDG_STATE_HOME: xdgStateHome,
        COORDINATION_STATE_DIR: stateFolder,
      }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("needs no HOME when COORDINATION_STATE_DIR is absolute", () => {
    const stateFolder = makeDirectory();
    writeStateRoster(stateFolder);

    expectRegroundText(
      runHook(compactInput(), { COORDINATION_STATE_DIR: stateFolder }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("prints COORDINATION_STATE_DIR without its trailing slash", () => {
    const stateFolder = makeDirectory();
    writeStateRoster(stateFolder);

    expectRegroundText(
      runHook(compactInput(), { COORDINATION_STATE_DIR: `${stateFolder}/` }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("falls back to the HOME state folder for an empty COORDINATION_STATE_DIR", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);

    expectRegroundText(
      runHook(compactInput(), { HOME: home, COORDINATION_STATE_DIR: "" }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("stays silent for a relative COORDINATION_STATE_DIR", () => {
    const { home } = homeWithRoster(ROSTER_LINE);
    const { pluginRoot, copied } = copiedPluginLauncher();
    const project = makeDirectory();
    for (const base of [
      join(pluginRoot, "hooks", "coordinator", "reground"),
      project,
    ]) {
      writeStateRoster(join(base, "relative-state"));
    }

    expectSilence(
      runHook(
        compactInput(),
        { HOME: home, COORDINATION_STATE_DIR: "relative-state" },
        project,
        [systemShell, copied],
      ),
    );
  });

  test("stays silent for a COORDINATION_STATE_DIR longer than 256 characters", () => {
    const { home } = homeWithRoster(ROSTER_LINE);
    const stateFolder = stateFolderOfLength(stateFolderLengthLimit + 1);
    writeStateRoster(stateFolder);

    expect(stateFolder).toHaveLength(stateFolderLengthLimit + 1);
    expectSilence(
      runHook(compactInput(), {
        HOME: home,
        COORDINATION_STATE_DIR: stateFolder,
      }),
    );
  });

  test("stays silent for a COORDINATION_STATE_DIR holding a newline", () => {
    const { home } = homeWithRoster(ROSTER_LINE);
    const stateFolder = join(makeDirectory(), "two\nlines");
    writeStateRoster(stateFolder);

    expectSilence(
      runHook(compactInput(), {
        HOME: home,
        COORDINATION_STATE_DIR: stateFolder,
      }),
    );
  });

  test("keeps the line under the byte limit for a 256-character state folder and the longest folder name", () => {
    const longestFolder = `a${"b".repeat(63)}`;
    const stateFolder = stateFolderOfLength(stateFolderLengthLimit);
    writeStateRoster(stateFolder, `${longestFolder}\n`);

    expect(stateFolder).toHaveLength(stateFolderLengthLimit);
    expectRegroundText(
      runHook(compactInput(), { COORDINATION_STATE_DIR: stateFolder }),
      handWrittenNamedRegroundTextOracle(stateFolder, longestFolder),
    );
  });
});
