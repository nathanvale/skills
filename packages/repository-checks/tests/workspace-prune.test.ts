import { expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder } from "@repo/test-support";
import { toolEnv } from "./support/tool-env.ts";

const shippedPackages = [
  {
    name: "@repo/hello-world",
    folder: "skills/engineering/hello-world",
    runtime: ["agent-cli-kernel"],
  },
  {
    name: "@repo/cv-tailor",
    folder: "skills/productivity/cv-tailor",
    runtime: ["agent-cli-kernel"],
  },
  {
    name: "@repo/google-contacts",
    folder: "skills/in-progress/google-contacts",
    runtime: ["agent-cli-kernel", "libphonenumber-js"],
  },
  {
    name: "@repo/coordinator-reground",
    folder: "hooks/coordinator/reground",
    runtime: ["agent-cli-kernel"],
  },
  {
    name: "@repo/test-design",
    folder: "skills/engineering/test-design",
    runtime: [],
  },
] as const;

const devOnlyFolders = ["packages/bundler", "packages/test-support"];
const toolTimeout = { timeout: 60_000, killSignal: "SIGKILL" } as const;

for (const shipped of shippedPackages)
  test(`turbo prune ${shipped.name} --production holds it and its runtime dependencies, installs frozen, and leaves out the build and test tooling`, () => {
    const folder = testFolder("workspace-prune-");
    try {
      const out = join(folder, "out");
      const pruned = Bun.spawnSync(
        [
          process.execPath,
          "run",
          "--silent",
          "prune",
          shipped.name,
          `--out-dir=${out}`,
        ],
        {
          cwd: repositoryRoot(),
          env: { ...toolEnv(), SKILLS_STATE_DIR: join(folder, "state") },
          stdout: "pipe",
          stderr: "pipe",
          ...toolTimeout,
        },
      );
      expect({
        exitCode: pruned.exitCode,
        stderr: pruned.stderr.toString(),
      }).toMatchObject({ exitCode: 0 });
      expect(existsSync(join(out, shipped.folder, "package.json"))).toBe(true);
      expect(
        devOnlyFolders.filter((dev) => existsSync(join(out, dev))),
      ).toEqual([]);
      const installed = Bun.spawnSync(
        [process.execPath, "install", "--frozen-lockfile"],
        {
          cwd: out,
          env: toolEnv(),
          stdout: "pipe",
          stderr: "pipe",
          ...toolTimeout,
        },
      );
      expect({
        exitCode: installed.exitCode,
        stderr: installed.exitCode === 0 ? "" : installed.stderr.toString(),
      }).toEqual({ exitCode: 0, stderr: "" });
      expect(
        shipped.runtime.filter(
          (dependency) =>
            !existsSync(join(out, shipped.folder, "node_modules", dependency)),
        ),
      ).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
