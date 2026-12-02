import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot } from "@repo/test-support";

const pinnedTurbo = "2.11.13";
const root = repositoryRoot();

function readJson(relativePath: string): unknown {
  return JSON.parse(readFileSync(join(root, relativePath), "utf8"));
}

function own(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function rootManifestProblems(manifest: unknown): string[] {
  const problems: string[] = [];
  if (own(manifest, "packageManager") !== undefined)
    problems.push(
      'package.json has a top-level "packageManager". Repair: declare Bun only under devEngines.packageManager.',
    );
  const declared = own(own(manifest, "devEngines"), "packageManager");
  const version = own(declared, "version");
  if (
    own(declared, "name") !== "bun" ||
    typeof version !== "string" ||
    !/^\d+\.\d+\.\d+$/.test(version)
  )
    problems.push(
      'package.json devEngines.packageManager does not name bun at an exact version. Repair: write { "name": "bun", "version": "<major.minor.patch>" }.',
    );
  if (own(own(manifest, "devDependencies"), "turbo") !== pinnedTurbo)
    problems.push(
      `package.json does not pin turbo at exactly ${pinnedTurbo}. Repair: write "turbo": "${pinnedTurbo}" under devDependencies.`,
    );
  return problems;
}

function undescribedTasks(turbo: unknown): string[] {
  const tasks = own(turbo, "tasks");
  if (typeof tasks !== "object" || tasks === null) return ["(no tasks)"];
  return Object.keys(tasks).filter((name) => {
    const description = own(own(tasks, name), "description");
    return typeof description !== "string" || description.trim() === "";
  });
}

test("the root declares Bun only under devEngines and pins turbo exactly", () => {
  const manifest = readJson("package.json");
  expect(rootManifestProblems(manifest)).toEqual([]);
  expect(own(own(manifest, "devEngines"), "packageManager")).toMatchObject({
    name: "bun",
    version: Bun.version,
  });
  expect(own(readJson("node_modules/turbo/package.json"), "version")).toBe(
    pinnedTurbo,
  );
});

test("a planted top-level packageManager or a loose turbo range is refused", () => {
  const read = readJson("package.json");
  const manifest = typeof read === "object" && read !== null ? read : {};
  const planted = { ...manifest, packageManager: "bun@1.4.4" };
  expect(rootManifestProblems(planted)).toEqual([
    'package.json has a top-level "packageManager". Repair: declare Bun only under devEngines.packageManager.',
  ]);
  const loose = {
    ...manifest,
    devDependencies: { turbo: `^${pinnedTurbo}` },
  };
  expect(rootManifestProblems(loose)).toEqual([
    `package.json does not pin turbo at exactly ${pinnedTurbo}. Repair: write "turbo": "${pinnedTurbo}" under devDependencies.`,
  ]);
});

test("every turbo.json task carries an agent-facing description", () => {
  expect(undescribedTasks(readJson("turbo.json"))).toEqual([]);
});

test("a turbo.json task with a missing or empty description is refused", () => {
  expect(
    undescribedTasks({
      tasks: {
        build: { description: "Bundle." },
        lint: {},
        test: { description: "  " },
      },
    }),
  ).toEqual(["lint", "test"]);
});

test("the bundled Turborepo docs, the pinned binary and the AGENTS.md pointer are all reachable offline", () => {
  const docsHelp = Bun.spawnSync(
    [join(root, "node_modules", ".bin", "turbo"), "docs", "--help"],
    { cwd: root, stdout: "pipe", stderr: "pipe", timeout: 20_000 },
  );
  const turboVersion = Bun.spawnSync(
    [join(root, "node_modules", ".bin", "turbo"), "--version"],
    { cwd: root, stdout: "pipe", stderr: "pipe", timeout: 20_000 },
  );
  const pointers = readFileSync(join(root, "AGENTS.md"), "utf8")
    .split("\n")
    .filter(
      (line) =>
        line.includes("turborepo") &&
        line.includes("node_modules/turbo/docs/README.md") &&
        line.includes("turbo docs"),
    );
  expect({
    bundledDocs: existsSync(
      join(root, "node_modules", "turbo", "docs", "README.md"),
    ),
    docsHelpExit: docsHelp.exitCode,
    installedTurbo: turboVersion.stdout.toString().trim(),
    agentsPointers: pointers.length,
  }).toEqual({
    bundledDocs: true,
    docsHelpExit: 0,
    installedTurbo: pinnedTurbo,
    agentsPointers: 1,
  });
});
