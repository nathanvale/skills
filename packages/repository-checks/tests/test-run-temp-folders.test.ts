import { afterEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  repositoryRoot,
  testFolder,
  testRunFolderVariable,
} from "@repo/test-support";

const testSupport = join(repositoryRoot(), "packages", "test-support");
const ownerModes = [0o000, 0o100, 0o200, 0o300, 0o400, 0o500, 0o600, 0o700];
const folders: string[] = [];
const newFolders: string[] = [];

afterEach(() => {
  for (const folder of newFolders.splice(0)) {
    if (existsSync(folder)) chmodSync(folder, 0o700);
  }
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

test("test-run reports a new temp folder of every owner permission mode and keeps the passing result", () => {
  const root = testFolder("test-run-temp-folders-");
  folders.push(root);
  const systemTemp = join(root, "system-temp");
  mkdirSync(systemTemp);
  writeFileSync(
    join(root, "bunfig.toml"),
    `[test]\npreload = [${JSON.stringify(join(testSupport, "src", "preload.ts"))}]\n`,
  );
  const added = ownerModes.map((mode) => ({
    mode,
    path: join(systemTemp, `mode-${mode.toString(8).padStart(3, "0")}`),
  }));
  writeFileSync(
    join(root, "fixture.test.ts"),
    [
      'import { test } from "bun:test";',
      'import { chmodSync, mkdirSync } from "node:fs";',
      'test("folders appear in the system temp folder during the run", () => {',
      `  for (const { mode, path } of ${JSON.stringify(added)}) {`,
      "    mkdirSync(path);",
      "    chmodSync(path, mode);",
      "  }",
      "});",
      "",
    ].join("\n"),
  );
  const env: Record<string, string | undefined> = {
    ...process.env,
    CI: "false",
    TMPDIR: systemTemp,
  };
  delete env[testRunFolderVariable];
  delete env.STATE_TEST_DIR;

  const ran = Bun.spawnSync(
    [process.execPath, join(testSupport, "bin", "test-run"), "fixture.test.ts"],
    {
      cwd: root,
      env,
      stdout: "pipe",
      stderr: "pipe",
      timeout: 60_000,
      killSignal: "SIGKILL",
    },
  );
  newFolders.push(...added.map(({ path }) => path));

  const stderr = ran.stderr.toString();
  const reported = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith(`${systemTemp}/`));
  expect(stderr).not.toContain("EACCES");
  expect(reported.toSorted()).toEqual(added.map(({ path }) => path));
  expect(ran.exitCode).toBe(0);
}, 70_000);
