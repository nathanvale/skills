import { expect, setDefaultTimeout, test } from "bun:test";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder } from "@repo/test-support";
import {
  rootMapBundles,
  workspaceBundle,
  workspaceGlobs,
} from "../src/bundles/rules.ts";
import { discoverSkills } from "../src/skills-catalog/skills-catalog.ts";
import { runCli } from "./support/run-cli.ts";

setDefaultTimeout(120_000);

const committedBundle = "packages/demo/dist/demo.mjs";

function kernelCatalog(): unknown {
  const manifest: unknown = JSON.parse(
    readFileSync(join(repositoryRoot(), "package.json"), "utf8"),
  );
  return Reflect.get(
    Object(Reflect.get(Object(manifest), "workspaces")),
    "catalog",
  );
}

function workspaceWithOneBundle(root: string): void {
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "bundles-fixture",
      private: true,
      workspaces: { packages: ["packages/*"], catalog: kernelCatalog() },
    }),
  );
  copyFileSync(join(repositoryRoot(), "bun.lock"), join(root, "bun.lock"));
  mkdirSync(join(root, "packages"));
  symlinkSync(
    join(repositoryRoot(), "packages", "bundler"),
    join(root, "packages", "bundler"),
  );
  const demo = join(root, "packages", "demo");
  mkdirSync(join(demo, "src"), { recursive: true });
  writeFileSync(
    join(demo, "package.json"),
    JSON.stringify({
      name: "@repo/demo",
      private: true,
      scripts: { build: "bundle src/main.ts dist/demo.mjs" },
    }),
  );
  writeFileSync(join(demo, "src", "main.ts"), "export const answer = 42;\n");
  const built = Bun.spawnSync(
    [
      process.execPath,
      join(root, "packages", "bundler", "bin", "bundle"),
      "src/main.ts",
      "dist/demo.mjs",
    ],
    { cwd: demo, stdout: "pipe", stderr: "pipe" },
  );
  if (built.exitCode !== 0)
    throw new Error(`fixture bundle failed: ${built.stderr.toString()}`);
}

function withWorkspace(run: (root: string) => void): void {
  const root = testFolder("bundles-check-");
  try {
    workspaceWithOneBundle(root);
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("bundles check passes when every committed bundle matches a fresh build", () => {
  withWorkspace((root) => {
    expect(runCli(["bundles", "check", "--root", root])).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          commandIdentity: "skills.bundles.check",
          causeCode: "SUCCESS_UNCHANGED",
          data: { root, checked: 1 },
        },
      },
    });
  });
});

test("bundles check refuses a committed bundle that differs from a fresh build by one byte", () => {
  withWorkspace((root) => {
    const bundle = join(root, committedBundle);
    const bytes = readFileSync(bundle);
    bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1;
    writeFileSync(bundle, bytes);
    const ran = runCli(["bundles", "check", "--root", root]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_BUNDLES_STALE" } },
    });
    expect(ran.message).toContain(`Stale bundles: ${committedBundle}.`);
  });
});

test("bundles check refuses a bundle whose committed file is missing", () => {
  withWorkspace((root) => {
    rmSync(join(root, committedBundle));
    const ran = runCli(["bundles", "check", "--root", root]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_BUNDLES_STALE" } },
    });
    expect(ran.message).toContain(`${committedBundle} (missing)`);
  });
});

test("bundles check names the bundle the bundler cannot build", () => {
  withWorkspace((root) => {
    rmSync(join(root, "packages", "demo", "src", "main.ts"));
    const ran = runCli(["bundles", "check", "--root", root]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_BUNDLE_BUILD_FAILED" } },
    });
    expect(ran.message).toContain(`Bundle build failed for ${committedBundle}`);
  });
});

test("bundles check refuses a committed source map that differs from a fresh build", () => {
  withWorkspace((root) => {
    const map = join(root, `${committedBundle}.map`);
    writeFileSync(
      map,
      readFileSync(map, "utf8").replace('"version"', '"version" '),
    );
    const ran = runCli(["bundles", "check", "--root", root]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_BUNDLES_STALE" } },
    });
    expect(ran.message).toContain(`Stale bundles: ${committedBundle}.map.`);
  });
});

test("bundles check refuses a bundle whose committed source map is missing", () => {
  withWorkspace((root) => {
    rmSync(join(root, `${committedBundle}.map`));
    const ran = runCli(["bundles", "check", "--root", root]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_BUNDLES_STALE" } },
    });
    expect(ran.message).toContain(`${committedBundle}.map (missing)`);
  });
});

function workspaceBundleCount(root: string): number {
  const readManifest = (folder: string): unknown =>
    JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const workspaceCount = workspaceGlobs
    .flatMap((pattern) =>
      [...new Bun.Glob(`${pattern}/package.json`).scanSync({ cwd: root })].map(
        (manifest) => join(root, manifest, ".."),
      ),
    )
    .filter(
      (folder) => workspaceBundle(folder, readManifest(folder)) !== undefined,
    ).length;
  return workspaceCount + rootMapBundles(root, readManifest(root)).length;
}

test("bundles check verifies every committed workspace bundle, including the reporting skill CLIs", {
  timeout: 120_000,
}, () => {
  const reportingBundles = [
    "skills/engineering/codebase-design/dist/cli.mjs",
    "skills/engineering/skills-retro/dist/cli.mjs",
    "skills/engineering/test-design/dist/cli.mjs",
    "skills/experimental/bun-design/dist/cli.mjs",
    "skills/experimental/node-design/dist/cli.mjs",
    "skills/experimental/typescript-design/dist/cli.mjs",
  ];
  expect(
    discoverSkills()
      .flatMap((skill) =>
        skill.portableCli !== null &&
        reportingBundles.includes(skill.portableCli)
          ? [skill.portableCli]
          : [],
      )
      .toSorted(),
  ).toEqual(reportingBundles);
  const expectedCount = workspaceBundleCount(repositoryRoot());
  expect(expectedCount).toBeGreaterThanOrEqual(reportingBundles.length);
  expect(runCli(["bundles", "check"])).toMatchObject({
    exitCode: 0,
    message: `Verified ${String(expectedCount)} workspace bundles and source maps match fresh builds.`,
  });
});
