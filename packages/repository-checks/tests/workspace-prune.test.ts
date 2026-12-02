import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder } from "@repo/test-support";
import { rootBin, toolEnv } from "./support/tool-env.ts";
import { entriesOf } from "./support/json-entries.ts";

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

function packageGraphTurboJson(folder: string): string {
  const parsed: unknown = JSON.parse(
    readFileSync(join(repositoryRoot(), "turbo.json"), "utf8"),
  );
  const config = new Map(entriesOf(parsed));
  const flags = new Map(entriesOf(config.get("futureFlags")));
  flags.set("affectedUsingTaskInputs", false);
  config.set("futureFlags", Object.fromEntries(flags));
  const variant = join(folder, "turbo.package-graph.json");
  writeFileSync(variant, JSON.stringify(Object.fromEntries(config)));
  return variant;
}

for (const shipped of shippedPackages)
  test(`turbo prune ${shipped.name} --production holds it and its runtime dependencies, installs frozen, and leaves out the build and test tooling`, () => {
    const folder = testFolder("workspace-prune-");
    try {
      const out = join(folder, "out");
      const pruned = Bun.spawnSync(
        [
          rootBin("turbo"),
          "prune",
          shipped.name,
          "--production",
          `--root-turbo-json=${packageGraphTurboJson(folder)}`,
          `--out-dir=${out}`,
        ],
        {
          cwd: repositoryRoot(),
          env: toolEnv(),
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
