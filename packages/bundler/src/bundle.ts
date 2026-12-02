import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

const KERNEL = "agent-cli-kernel";
const USAGE = "Usage: bundle <entry.ts> <output.mjs>\n";
const REBUILD =
  "run bun install --frozen-lockfile, then turbo run build in this package.";

class Refusal extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly repair: string,
  ) {
    super(message);
  }
}

function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return undefined;
  return new Map(Object.entries(value)).get(key);
}

function readJson(path: string): unknown {
  try {
    return Bun.JSONC.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(
      `${path} cannot be read as JSON: ${error instanceof Error ? error.message : String(error)}. Repair: restore it, then run bundle again.`,
      { cause: error },
    );
  }
}

function workspaceRoot(start: string): string {
  let folder = resolve(start);
  for (;;) {
    const manifest = join(folder, "package.json");
    if (
      existsSync(manifest) &&
      field(readJson(manifest), "workspaces") !== undefined
    )
      return folder;
    const parent = dirname(folder);
    if (parent === folder)
      throw new Refusal(
        "bundle_no_workspace",
        `No package.json with "workspaces" holds ${start}.`,
        "run bundle from a package inside the workspace.",
      );
    folder = parent;
  }
}

function catalogPin(root: string): string {
  const spec = field(
    field(field(readJson(join(root, "package.json")), "workspaces"), "catalog"),
    KERNEL,
  );
  const pinned =
    typeof spec === "string" ? /#([0-9a-f]{40})$/.exec(spec)?.[1] : undefined;
  if (pinned === undefined)
    throw new Refusal(
      "bundle_kernel_mismatch",
      `The root package.json catalog does not pin ${KERNEL} to a full 40-character commit, so no bundle can be stamped.`,
      `pin workspaces.catalog["${KERNEL}"] to a full commit, then ${REBUILD}`,
    );
  return pinned;
}

function lockedCommit(root: string): string | undefined {
  const path = join(root, "bun.lock");
  if (lstatSync(path, { throwIfNoEntry: false })?.isFile() !== true)
    return undefined;
  const resolution = field(field(readJson(path), "packages"), KERNEL);
  const resolved: unknown = Array.isArray(resolution) ? resolution[0] : "";
  return typeof resolved === "string"
    ? /#([0-9a-f]{7,40})$/.exec(resolved)?.[1]
    : undefined;
}

function kernelCommit(root: string): string {
  const pinned = catalogPin(root);
  const commit = lockedCommit(root);
  if (commit === undefined || !pinned.startsWith(commit))
    throw new Refusal(
      "bundle_kernel_mismatch",
      `The catalog pins ${KERNEL} at ${pinned}, and bun.lock resolves ${commit ?? `no ${KERNEL} commit`}.`,
      `run bun install so bun.lock resolves the pinned commit, then ${REBUILD}`,
    );
  return pinned;
}

async function render(entry: string, banner: string): Promise<Buffer> {
  const built = await Bun.build({
    entrypoints: [entry],
    target: "bun",
    format: "esm",
    minify: true,
    sourcemap: "none",
    banner,
    throw: false,
  });
  const [output] = built.outputs;
  if (!built.success || built.outputs.length !== 1 || output === undefined)
    throw new Error(
      `Bun.build cannot bundle ${entry} into one file: ${built.logs.map((log) => log.message).join("; ") || `${built.outputs.length} outputs`}. Repair: fix ${entry}, then run bundle again.`,
    );
  return Buffer.from(await output.arrayBuffer());
}

async function bundle(
  cwd: string,
  entry: string,
  output: string,
): Promise<string> {
  const entryPath = resolve(cwd, entry);
  if (lstatSync(entryPath, { throwIfNoEntry: false })?.isFile() !== true)
    throw new Refusal(
      "bundle_entry_missing",
      `No entry file at ${entryPath}.`,
      "create the entry, or fix the build script that names it.",
    );
  const banner = `// bundle: ${KERNEL}@${kernelCommit(workspaceRoot(cwd))} bun@${Bun.version}`;
  const rendered = await render(entryPath, banner);
  const outputPath = resolve(cwd, output);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, rendered);
  return `Built ${output} (${rendered.length} bytes).`;
}

async function main(args: readonly string[], cwd: string): Promise<number> {
  const [entry, output] = args;
  if (args.length !== 2 || entry === undefined || output === undefined) {
    process.stderr.write(USAGE);
    return 2;
  }
  try {
    process.stdout.write(`${await bundle(cwd, entry, output)}\n`);
    return 0;
  } catch (error) {
    if (error instanceof Refusal) {
      process.stderr.write(
        `${error.code}: ${error.message}\nRepair: ${error.repair}\n`,
      );
      return 1;
    }
    process.stderr.write(
      `bundle: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 2;
  }
}

export async function runBundleCli(): Promise<void> {
  process.exitCode = await main(process.argv.slice(2), process.cwd());
}
