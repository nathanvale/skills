import { expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder, toolEnv } from "@repo/test-support";
import { rootBin } from "./support/tool-env.ts";
import { workspaceManifests } from "./support/workspace-layout.ts";

const toolTimeout = { timeout: 60_000, killSignal: "SIGKILL" } as const;

function versionOf(folder: string): unknown {
  return Reflect.get(
    Object(JSON.parse(readFileSync(join(folder, "package.json"), "utf8"))),
    "version",
  );
}

function run(cwd: string, command: readonly string[]) {
  return Bun.spawnSync([...command], {
    cwd,
    env: { ...toolEnv(), GITHUB_TOKEN: "" },
    stdout: "pipe",
    stderr: "pipe",
    ...toolTimeout,
  });
}

test("changeset version writes the root CHANGELOG.md without a GitHub token and bumps only the root plugin version, never a private @repo package", () => {
  const copy = testFolder("changeset-version-");
  try {
    const root = repositoryRoot();
    const packages = workspaceManifests(root);
    mkdirSync(join(copy, ".changeset"));
    for (const { folder } of packages)
      mkdirSync(join(copy, folder), { recursive: true });
    for (const file of [
      "package.json",
      "bun.lock",
      join(".changeset", "config.json"),
      ...packages.map(({ folder }) => join(folder, "package.json")),
    ])
      cpSync(join(root, file), join(copy, file));
    const rootBefore = versionOf(copy);
    expect(run(copy, ["git", "init", "--quiet"]).exitCode).toBe(0);
    expect(
      run(copy, [
        "git",
        "add",
        "--",
        "package.json",
        "bun.lock",
        ".changeset",
        "skills",
        "hooks",
        "packages",
      ]).exitCode,
    ).toBe(0);
    expect(
      run(copy, [
        "git",
        "-c",
        "user.name=fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "commit",
        "--quiet",
        "-m",
        "baseline",
      ]).exitCode,
    ).toBe(0);
    writeFileSync(
      join(copy, ".changeset", "root-change.md"),
      '---\n"skills": minor\n---\n\nA plugin change.\n',
    );
    writeFileSync(
      join(copy, ".changeset", "package-change.md"),
      `---\n${packages.map(({ name }) => `"${String(name)}": minor\n`).join("")}---\n\nA package change.\n`,
    );
    const versioned = run(copy, [rootBin("changeset"), "version"]);
    expect({
      exitCode: versioned.exitCode,
      stderr: versioned.exitCode === 0 ? "" : versioned.stderr.toString(),
    }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    const rootVersion = versionOf(copy);
    const changelog = readFileSync(join(copy, "CHANGELOG.md"), "utf8");
    expect({
      rootChanged: rootVersion !== rootBefore,
      rootHeading: changelog.includes(`## ${String(rootVersion)}\n`),
      rootEntry: changelog.includes("A plugin change."),
      packageEntry: changelog.includes("A package change."),
      packagesBumped: packages
        .filter(({ folder }) => versionOf(join(copy, folder)) !== "0.0.0")
        .map(({ name }) => name),
      packageChangelogs: packages
        .filter(({ folder }) => existsSync(join(copy, folder, "CHANGELOG.md")))
        .map(({ name }) => name),
    }).toEqual({
      rootChanged: true,
      rootHeading: true,
      rootEntry: true,
      packageEntry: false,
      packagesBumped: [],
      packageChangelogs: [],
    });
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
