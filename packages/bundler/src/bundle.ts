import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

const KERNEL = "agent-cli-kernel";
const USAGE =
  "Usage: bundle <entry.ts> <output.mjs> [--committed-output=<output.mjs>]\n";
const COMMITTED_OUTPUT = "--committed-output=";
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

type Rendered = { readonly code: Buffer; readonly map: Buffer };

function mapSourcesFrom(
  text: string,
  cwd: string,
  committedFolder: string,
): Buffer {
  const map: unknown = JSON.parse(text);
  const sources = field(map, "sources");
  if (typeof map !== "object" || map === null || !Array.isArray(sources))
    throw new Error(
      "Bun.build wrote a source map without a sources list. Repair: check the Bun version against the toolchain pin, then run bundle again.",
    );
  const rebased = {
    ...map,
    sources: sources.map((source: unknown) =>
      typeof source === "string"
        ? relative(committedFolder, resolve(cwd, source))
        : source,
    ),
  };
  return Buffer.from(`${JSON.stringify(rebased)}\n`);
}

async function render(
  entry: string,
  banner: string,
  cwd: string,
  committed: string,
): Promise<Rendered> {
  const built = await Bun.build({
    entrypoints: [entry],
    target: "bun",
    format: "esm",
    minify: true,
    sourcemap: "linked",
    naming: basename(committed),
    banner,
    throw: false,
  });
  const code = built.outputs.find((output) => output.kind === "entry-point");
  const map = built.outputs.find((output) => output.kind === "sourcemap");
  if (
    !built.success ||
    built.outputs.length !== 2 ||
    code === undefined ||
    map === undefined
  )
    throw new Error(
      `Bun.build cannot bundle ${entry} into one file and its source map: ${built.logs.map((log) => log.message).join("; ") || `${built.outputs.length} outputs`}. Repair: fix ${entry}, then run bundle again.`,
    );
  return {
    code: Buffer.from(await code.arrayBuffer()),
    map: mapSourcesFrom(await map.text(), cwd, dirname(committed)),
  };
}

async function bundle(
  cwd: string,
  entry: string,
  output: string,
  committedOutput: string,
): Promise<string> {
  const entryPath = resolve(cwd, entry);
  if (lstatSync(entryPath, { throwIfNoEntry: false })?.isFile() !== true)
    throw new Refusal(
      "bundle_entry_missing",
      `No entry file at ${entryPath}.`,
      "create the entry, or fix the build script that names it.",
    );
  const banner = `// bundle: ${KERNEL}@${kernelCommit(workspaceRoot(cwd))} bun@${Bun.version}`;
  const rendered = await render(
    entryPath,
    banner,
    cwd,
    resolve(cwd, committedOutput),
  );
  const outputPath = resolve(cwd, output);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, rendered.code);
  writeFileSync(`${outputPath}.map`, rendered.map);
  return `Built ${output} (${rendered.code.length} bytes) and ${output}.map (${rendered.map.length} bytes).`;
}

async function main(args: readonly string[], cwd: string): Promise<number> {
  const [entry, output, committed] = args;
  if (
    args.length < 2 ||
    args.length > 3 ||
    entry === undefined ||
    output === undefined ||
    (committed !== undefined && !committed.startsWith(COMMITTED_OUTPUT))
  ) {
    process.stderr.write(USAGE);
    return 2;
  }
  const committedOutput = committed?.slice(COMMITTED_OUTPUT.length) || output;
  try {
    process.stdout.write(
      `${await bundle(cwd, entry, output, committedOutput)}\n`,
    );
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
