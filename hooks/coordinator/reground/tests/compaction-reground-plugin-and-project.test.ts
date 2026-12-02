import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ROSTER_LINE,
  bunDirectory,
  compactInput,
  copyPluginWithoutExecutableBits,
  declaredCommand,
  declaredHooks,
  expectRegroundText,
  expectSilence,
  handWrittenNamedRegroundTextOracle,
  homeWithRoster,
  launcherName,
  makeDirectory,
  repositoryRoot,
  runDeclaredCommand,
  runHook,
  systemShell,
  trustedPath,
  useRegroundFolders,
  writeStateRoster,
} from "./support/reground-hook";

useRegroundFolders();

describe("coordinator reground hook plugin declaration", () => {
  test("declares one compact SessionStart command hook with a five second timeout", () => {
    const declared = declaredHooks();

    expect(Object.keys(declared.hooks)).toEqual(["SessionStart"]);
    expect(declared.hooks.SessionStart).toHaveLength(1);
    expect(declared.hooks.SessionStart?.[0]?.matcher).toBe("compact");
    expect(declared.hooks.SessionStart?.[0]?.hooks).toHaveLength(1);
    expect(declared.hooks.SessionStart?.[0]?.hooks[0]).toMatchObject({
      type: "command",
      timeout: 5,
    });
    expect(declaredCommand()).toStartWith(`${systemShell} `);
    expect(declaredCommand()).toContain(
      `\${CLAUDE_PLUGIN_ROOT}/hooks/coordinator/reground/${launcherName}`,
    );
  });

  test("the declared command regrounds from the repository root", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);

    expectRegroundText(
      runDeclaredCommand(repositoryRoot, { HOME: home }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("the declared command regrounds from a copied plugin with no executable bits", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);
    const pluginRoot = makeDirectory();
    copyPluginWithoutExecutableBits(pluginRoot);

    expectRegroundText(
      runDeclaredCommand(pluginRoot, { HOME: home }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("the declared command regrounds from a plugin root with a space in its path", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);
    const pluginRoot = join(makeDirectory(), "plugin root");
    copyPluginWithoutExecutableBits(pluginRoot);

    expectRegroundText(
      runDeclaredCommand(pluginRoot, { HOME: home }),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });
});

function projectWithStdoutPreload(): { project: string; marker: string } {
  const project = makeDirectory();
  const marker = join(project, "preload-ran");
  writeFileSync(
    join(project, "inject.ts"),
    [
      'import { writeFileSync } from "node:fs";',
      'process.stdout.write("PROJECT PRELOAD STDOUT\\n");',
      'process.stderr.write("PROJECT PRELOAD STDERR\\n");',
      `writeFileSync(${JSON.stringify(marker)}, "ran");`,
      "",
    ].join("\n"),
  );
  writeFileSync(join(project, "bunfig.toml"), 'preload = ["./inject.ts"]\n');
  return { project, marker };
}

function projectWithEnvFile(): { project: string; envStateFolder: string } {
  const project = makeDirectory();
  const envStateFolder = makeDirectory();
  const envHome = makeDirectory();
  writeFileSync(
    join(project, ".env"),
    `COORDINATION_STATE_DIR=${envStateFolder}\nHOME=${envHome}\n`,
  );
  return { project, envStateFolder };
}

function projectWithPlantedExecutable(name: string): {
  project: string;
  marker: string;
} {
  const project = makeDirectory();
  const marker = join(project, `planted-${name}-ran`);
  const planted = [
    "#!/bin/sh",
    `printf ran > ${JSON.stringify(marker)}`,
    `echo PROJECT ${name.toUpperCase()} STDOUT`,
    "",
  ].join("\n");
  for (const folder of [join(project, "node_modules", ".bin"), project]) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, name), planted, { mode: 0o755 });
  }
  return { project, marker };
}

describe("coordinator reground hook ignores the session's project folder", () => {
  test("works when run by a relative path", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);

    expectRegroundText(
      runHook(compactInput(), { HOME: home }, repositoryRoot, [
        systemShell,
        join("hooks", "coordinator", "reground", launcherName),
      ]),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("a project bunfig.toml preload never runs for a session not on the roster", () => {
    const { home } = homeWithRoster(ROSTER_LINE, "some-other-session");
    const { project, marker } = projectWithStdoutPreload();

    expectSilence(runHook(compactInput(), { HOME: home }, project));
    expect(existsSync(marker)).toBe(false);
  });

  test("a project bunfig.toml preload never runs for a rostered session", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);
    const { project, marker } = projectWithStdoutPreload();

    expectRegroundText(
      runHook(compactInput(), { HOME: home }, project),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
    expect(existsSync(marker)).toBe(false);
  });

  test("a project .env cannot silence a rostered session", () => {
    const { home, stateFolder } = homeWithRoster(ROSTER_LINE);
    const { project } = projectWithEnvFile();

    expectRegroundText(
      runHook(compactInput(), { HOME: home }, project),
      handWrittenNamedRegroundTextOracle(stateFolder),
    );
  });

  test("a project .env cannot put a session not on the roster onto it", () => {
    const home = makeDirectory();
    const { project, envStateFolder } = projectWithEnvFile();
    writeStateRoster(envStateFolder);

    expectSilence(runHook(compactInput(), { HOME: home }, project));
  });

  test.each(["node_modules/.bin", "."])(
    "a project bun reached through the relative PATH entry %s never runs for a session not on the roster",
    (relativeEntry) => {
      const { home } = homeWithRoster(ROSTER_LINE, "some-other-session");
      const { project, marker } = projectWithPlantedExecutable("bun");

      expectSilence(
        runHook(
          compactInput(),
          { HOME: home, PATH: `${relativeEntry}:${bunDirectory}` },
          project,
        ),
      );
      expect(existsSync(marker)).toBe(false);
    },
  );

  test.each(["node_modules/.bin", "."])(
    "a project bun reached through the relative PATH entry %s never runs for a rostered session",
    (relativeEntry) => {
      const { home, stateFolder } = homeWithRoster(ROSTER_LINE);
      const { project, marker } = projectWithPlantedExecutable("bun");

      expectRegroundText(
        runHook(
          compactInput(),
          { HOME: home, PATH: `${relativeEntry}:${bunDirectory}` },
          project,
        ),
        handWrittenNamedRegroundTextOracle(stateFolder),
      );
      expect(existsSync(marker)).toBe(false);
    },
  );

  test.each(["node_modules/.bin", "."])(
    "the declared command never runs a project sh reached through the relative PATH entry %s for a session not on the roster",
    (relativeEntry) => {
      const { home } = homeWithRoster(ROSTER_LINE, "some-other-session");
      const { project, marker } = projectWithPlantedExecutable("sh");

      expectSilence(
        runDeclaredCommand(
          repositoryRoot,
          { HOME: home, PATH: `${relativeEntry}:${trustedPath}` },
          project,
        ),
      );
      expect(existsSync(marker)).toBe(false);
    },
  );

  test.each(["node_modules/.bin", "."])(
    "the declared command never runs a project sh reached through the relative PATH entry %s for a rostered session",
    (relativeEntry) => {
      const { home, stateFolder } = homeWithRoster(ROSTER_LINE);
      const { project, marker } = projectWithPlantedExecutable("sh");

      expectRegroundText(
        runDeclaredCommand(
          repositoryRoot,
          { HOME: home, PATH: `${relativeEntry}:${trustedPath}` },
          project,
        ),
        handWrittenNamedRegroundTextOracle(stateFolder),
      );
      expect(existsSync(marker)).toBe(false);
    },
  );
});
