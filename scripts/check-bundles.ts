import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

type Bundle = {
  readonly folder: string;
  readonly entry: string;
  readonly output: string;
};

const workspaceGlobs = ["skills/*/*", "hooks/*/*", "packages/*"];
const buildPattern = /^bundle (\S+\.ts) (\S+\.mjs)$/;

function objectEntries(value: unknown): [string, unknown][] {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.entries(value)
    : [];
}

function own(value: unknown, key: string): unknown {
  return objectEntries(value).find(([name]) => name === key)?.[1];
}

function readManifest(folder: string): unknown {
  return JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
}

function packageFolders(root: string): string[] {
  return workspaceGlobs.flatMap((pattern) =>
    [...new Bun.Glob(`${pattern}/package.json`).scanSync({ cwd: root })].map(
      (manifest) => join(root, manifest, ".."),
    ),
  );
}

function workspaceBundles(root: string): Bundle[] {
  return packageFolders(root).flatMap((folder) => {
    const build = own(own(readManifest(folder), "scripts"), "build");
    const match = typeof build === "string" ? buildPattern.exec(build) : null;
    if (match === null) return [];
    const [, entry = "", output = ""] = match;
    return [{ folder, entry, output }];
  });
}

function rootMapBundles(root: string): Bundle[] {
  return objectEntries(own(readManifest(root), "bundles")).flatMap(
    ([output, entry]) =>
      typeof entry === "string" ? [{ folder: root, entry, output }] : [],
  );
}

function bundlesOf(root: string): Bundle[] {
  return [...workspaceBundles(root), ...rootMapBundles(root)].toSorted(
    (a, b) => (join(a.folder, a.output) < join(b.folder, b.output) ? -1 : 1),
  );
}

function bundleBin(root: string): string {
  return join(root, "packages", "bundler", "bin", "bundle");
}

function staleBundles(root: string, scratch: string): string[] {
  const stale: string[] = [];
  for (const [index, bundle] of bundlesOf(root).entries()) {
    const fresh = join(scratch, String(index), bundle.output);
    const built = Bun.spawnSync(
      [process.execPath, bundleBin(root), bundle.entry, fresh],
      { cwd: bundle.folder, stdout: "pipe", stderr: "pipe" },
    );
    const named = relative(root, join(bundle.folder, bundle.output));
    if (built.exitCode !== 0)
      throw new Error(
        `bundle failed for ${named}: ${built.stderr.toString().trim()}`,
      );
    const committed = join(bundle.folder, bundle.output);
    if (!existsSync(committed)) {
      stale.push(`${named} (missing)`);
      continue;
    }
    if (!readFileSync(committed).equals(readFileSync(fresh))) stale.push(named);
  }
  return stale;
}

function main(root: string): number {
  const scratch = mkdtempSync(join(tmpdir(), "check-bundles-"));
  try {
    const count = bundlesOf(root).length;
    const stale = staleBundles(root, scratch);
    if (stale.length > 0) {
      process.stderr.write(
        `bundle_stale: Stale bundles: ${stale.join(", ")}.\nRepair: run bun install --frozen-lockfile, then turbo run build --force, and commit each dist/ file named above.\n`,
      );
      return 1;
    }
    process.stdout.write(
      `Verified ${count} workspace bundle${count === 1 ? "" : "s"} match fresh builds.\n`,
    );
    return 0;
  } catch (error) {
    process.stderr.write(
      `check-bundles: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 2;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) process.exitCode = main(process.cwd());
