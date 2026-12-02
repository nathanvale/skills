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
import { repositoryRoot, testFolder } from "@repo/test-support";
import { rootBin, toolEnv } from "./support/tool-env.ts";

const cvTailor = join("skills", "productivity", "cv-tailor");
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
    env: toolEnv(),
    stdout: "pipe",
    stderr: "pipe",
    ...toolTimeout,
  });
}

test("changeset version bumps only the root plugin version and its changelog, never a private @repo package", () => {
  const copy = testFolder("changeset-version-");
  try {
    const root = repositoryRoot();
    mkdirSync(join(copy, ".changeset"));
    mkdirSync(join(copy, cvTailor), { recursive: true });
    for (const file of [
      "package.json",
      "bun.lock",
      join(".changeset", "config.json"),
      join(cvTailor, "package.json"),
    ])
      cpSync(join(root, file), join(copy, file));
    writeFileSync(
      join(copy, ".changeset", "root-change.md"),
      '---\n"skills": minor\n---\n\nA plugin change.\n',
    );
    writeFileSync(
      join(copy, ".changeset", "package-change.md"),
      '---\n"@repo/cv-tailor": minor\n---\n\nA package change.\n',
    );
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
    const versioned = run(copy, [rootBin("changeset"), "version"]);
    expect({
      exitCode: versioned.exitCode,
      stderr: versioned.exitCode === 0 ? "" : versioned.stderr.toString(),
    }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    expect({
      rootChanged: versionOf(copy) !== rootBefore,
      rootChangelog: existsSync(join(copy, "CHANGELOG.md")),
      packageVersion: versionOf(join(copy, cvTailor)),
      packageChangelog: existsSync(join(copy, cvTailor, "CHANGELOG.md")),
    }).toEqual({
      rootChanged: true,
      rootChangelog: true,
      packageVersion: "0.0.0",
      packageChangelog: false,
    });
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
