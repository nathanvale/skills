import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder, toolEnv } from "@repo/test-support";
import { runProcess } from "./skills-process.ts";

export type FixturePackage = {
  readonly name: string;
  readonly scripts: Readonly<Record<string, string>>;
};

export function writeFixturePackage(root: string, fixture: FixturePackage) {
  const folder = join(root, "pkgs", fixture.name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "package.json"),
    `${JSON.stringify({ name: fixture.name, private: true, scripts: fixture.scripts }, null, 2)}\n`,
  );
}

function mustRun(argv: readonly string[]): void {
  const ran = runProcess(argv, toolEnv());
  if (ran.exitCode !== 0)
    throw new Error(`${argv.join(" ")} failed: ${ran.stderr}`);
}

export function turboFixture(prefix: string, testScript: string): string {
  const root = testFolder(prefix);
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "turbo-fixture",
      private: true,
      workspaces: ["pkgs/*"],
      devEngines: { packageManager: { name: "bun", version: Bun.version } },
    }),
  );
  writeFileSync(join(root, ".gitignore"), "node_modules/\n.turbo/\n");
  writeFileSync(
    join(root, "turbo.json"),
    JSON.stringify({
      tasks: {
        build: { description: "Fixture build task.", outputs: [] },
        test: {
          description: "Fixture test task that hashes PATH.",
          env: ["PATH"],
          outputs: [],
        },
      },
    }),
  );
  writeFixturePackage(root, {
    name: "fixture",
    scripts: { test: testScript },
  });
  mustRun([process.execPath, "install", `--cwd=${root}`]);
  mkdirSync(join(root, "node_modules", ".bin"), { recursive: true });
  symlinkSync(
    join(repositoryRoot(), "node_modules", ".bin", "turbo"),
    join(root, "node_modules", ".bin", "turbo"),
  );
  mustRun(["git", "-C", root, "init", "--quiet", "--initial-branch=main"]);
  mustRun([
    "git",
    "-C",
    root,
    "add",
    "--",
    ".gitignore",
    "package.json",
    "turbo.json",
    "bun.lock",
    "pkgs",
  ]);
  mustRun([
    "git",
    "-C",
    root,
    "-c",
    "user.name=fixture",
    "-c",
    "user.email=fixture@example.com",
    "commit",
    "--quiet",
    "--message=fixture",
  ]);
  return root;
}
