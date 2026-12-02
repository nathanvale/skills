import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import type { ProgramRun } from "../shared/programs.ts";
import { runProgram } from "../shared/programs.ts";
import type { TreeEntry } from "./fallow-output.ts";
import {
  extendedRepositoryPath,
  fallowFailed,
  ignoreFiles,
  inertLines,
  parseReportedMarkers,
  parseTreeEntries,
  pinnedFallowRepair,
  requireRegularFile,
  settingsExtends,
  settingsFiles,
  settingsInvalid,
} from "./fallow-output.ts";
import type { Git } from "./git.ts";
import { errorText, refuse } from "./rules.ts";

const fallowMilliseconds = 60_000;
const maximumExtendsDepth = 16;
const healthArguments = [
  "health",
  "--complexity",
  "--no-type-aware",
  "--report-only",
  "--format",
  "json",
  "--quiet",
  "--no-cache",
  "--max-cyclomatic",
  "0",
  "--max-cognitive",
  "0",
  "--max-file-lines",
  "1",
];
const suppressionsArguments = [
  "suppressions",
  "--no-type-aware",
  "--format",
  "json",
  "--quiet",
  "--no-cache",
];

export type Fallow = {
  readonly programs: ProgramsCapability;
  readonly path: ParsedPath;
};

type Measurement = {
  readonly git: Git;
  readonly fallow: Fallow;
  readonly folder: string;
};

export function requireFallow(path: ParsedPath): void {
  if (!existsSync(path))
    refuse(
      "DOMAIN_PROGRAM_MISSING",
      `fallow is not at ${path}. Repair: run bun install --frozen-lockfile, or pass --fallow with the pinned fallow's path, then run this check again.`,
    );
}

async function startFallow(
  measurement: Measurement,
  fallowArguments: readonly string[],
): Promise<ProgramRun> {
  try {
    return await runProgram(
      measurement.fallow.programs,
      measurement.fallow.path,
      fallowArguments,
      fallowMilliseconds,
    );
  } catch (error) {
    return {
      ok: false,
      detail: errorText(error),
    };
  }
}

async function runFallow(
  measurement: Measurement,
  fallowArguments: readonly string[],
  tree: string,
  settingsFile: string,
  revision: string,
): Promise<string> {
  const [subcommand = "health"] = fallowArguments;
  const report = join(measurement.folder, `${basename(tree)}-health.json`);
  const reportArguments =
    subcommand === "health" ? ["--output-file", report] : [];
  const ran = await startFallow(measurement, [
    ...fallowArguments,
    "--config",
    settingsFile,
    "--root",
    tree,
    ...reportArguments,
  ]);
  if (!ran.ok)
    return refuse(
      fallowFailed,
      `fallow ${subcommand} at ${revision} failed: ${ran.detail}. Repair: run bun install --frozen-lockfile and verify .fallowrc.json, then run this check again.`,
    );
  if (subcommand !== "health") return ran.stdout;
  if (!existsSync(report))
    refuse(
      fallowFailed,
      `fallow health at ${revision} exited 0 but wrote no report at ${report}. ${pinnedFallowRepair}`,
    );
  return readFileSync(report, "utf8");
}

async function checkoutTree(
  measurement: Measurement,
  revision: string,
  name: string,
): Promise<string> {
  const index = join(measurement.folder, `${name}.index`);
  const tree = join(measurement.folder, name);
  mkdirSync(tree, { recursive: true });
  await measurement.git.must(
    ["read-tree", revision],
    `fetch ${revision} with full history`,
    index,
  );
  await measurement.git.must(
    ["checkout-index", "-a", `--prefix=${tree}/`],
    "run git fsck",
    index,
  );
  return tree;
}

async function treeEntry(
  git: Git,
  revision: string,
  path: string,
): Promise<TreeEntry | undefined> {
  const listed = await git.must(
    ["ls-tree", "-z", revision, "--", path],
    `fetch ${revision} with full history`,
  );
  return parseTreeEntries(listed).get(path);
}

type SettingsCopy = {
  readonly git: Git;
  readonly revision: string;
  readonly baseTree: string;
  readonly settingsFolder: string;
  readonly visited: Set<string>;
};

function copySetting(copy: SettingsCopy, path: string, entry: TreeEntry) {
  requireRegularFile(entry, path, copy.revision);
  const bytes = readFileSync(join(copy.baseTree, path));
  const destination = join(copy.settingsFolder, path);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, bytes);
  return bytes;
}

async function copyExtended(
  copy: SettingsCopy,
  fromFile: string,
  bytes: Uint8Array,
  depth: number,
): Promise<void> {
  if (depth > maximumExtendsDepth)
    refuse(
      settingsInvalid,
      `${fromFile} at ${copy.revision} exceeds the maximum extends depth (${String(maximumExtendsDepth)}). Repair: shorten the extends chain in the base revision, then run this check again.`,
    );
  for (const specifier of settingsExtends(bytes, fromFile, copy.revision)) {
    const target = extendedRepositoryPath(fromFile, specifier, copy.revision);
    if (target === undefined || copy.visited.has(target)) continue;
    copy.visited.add(target);
    const entry =
      (await treeEntry(copy.git, copy.revision, target)) ??
      refuse(
        settingsInvalid,
        `${fromFile} at ${copy.revision} extends "${specifier}" (${target}), which does not exist at ${copy.revision}. Repair: commit ${target} in the base revision, then run this check again.`,
      );
    const targetBytes = copySetting(copy, target, entry);
    await copyExtended(copy, target, targetBytes, depth + 1);
  }
}

async function baseSettingsFile(
  measurement: Measurement,
  revision: string,
  baseTree: string,
): Promise<string> {
  const listed = await measurement.git.must(
    ["ls-tree", "-z", revision, "--", ...settingsFiles],
    `fetch ${revision} with full history`,
  );
  const entries = parseTreeEntries(listed);
  const name = settingsFiles.find((file) => entries.has(file));
  const entry = name === undefined ? undefined : entries.get(name);
  if (name === undefined || entry === undefined) {
    const empty = join(measurement.folder, ".fallowrc.json");
    writeFileSync(empty, "{}\n");
    return empty;
  }
  const copy: SettingsCopy = {
    git: measurement.git,
    revision,
    baseTree,
    settingsFolder: join(measurement.folder, "settings"),
    visited: new Set([name]),
  };
  const bytes = copySetting(copy, name, entry);
  await copyExtended(copy, name, bytes, 0);
  return join(copy.settingsFolder, name);
}

function removeIgnoreFiles(tree: string): void {
  for (const path of readdirSync(tree, { recursive: true, encoding: "utf8" }))
    if (ignoreFiles.has(basename(path)))
      rmSync(join(tree, path), { force: true });
}

function insideTree(realTree: string, path: string, revision: string): string {
  const where = `fallow suppressions at ${revision} reported ${path}`;
  const target = resolve(realTree, path);
  const within = (folder: string) =>
    folder === realTree || folder.startsWith(`${realTree}${sep}`);
  if (path.includes("\0") || !target.startsWith(`${realTree}${sep}`))
    refuse(
      fallowFailed,
      `${where}, outside the measured tree. Repair: commit regular files inside the repository, then run this check again.`,
    );
  const parent = existsSync(dirname(target))
    ? realpathSync(dirname(target))
    : refuse(
        fallowFailed,
        `${where}, which does not exist in the measured tree. ${pinnedFallowRepair}`,
      );
  if (!within(parent))
    refuse(
      fallowFailed,
      `${where}, through a symbolic link outside the measured tree. Repair: commit ${path} as a regular file without a symbolic link, then run this check again.`,
    );
  if (lstatSync(target, { throwIfNoEntry: false })?.isFile() !== true)
    refuse(
      fallowFailed,
      `${where}, which is not a regular file. Repair: commit ${path} as a regular file in the repository, then run this check again.`,
    );
  return target;
}

async function makeReportedMarkersInert(
  measurement: Measurement,
  revision: string,
  tree: string,
  settingsFile: string,
): Promise<void> {
  const output = await runFallow(
    measurement,
    suppressionsArguments,
    tree,
    settingsFile,
    revision,
  );
  const realTree = realpathSync(tree);
  for (const [path, lines] of parseReportedMarkers(output, revision)) {
    const target = insideTree(realTree, path, revision);
    const text = readFileSync(target, "latin1");
    writeFileSync(target, inertLines(text, path, lines, revision), "latin1");
  }
}

async function measureTree(
  measurement: Measurement,
  revision: string,
  tree: string,
  settingsFile: string,
): Promise<string> {
  removeIgnoreFiles(tree);
  await makeReportedMarkersInert(measurement, revision, tree, settingsFile);
  return runFallow(measurement, healthArguments, tree, settingsFile, revision);
}

export async function measureAtBaseSettings(
  git: Git,
  fallow: Fallow,
  baseCommit: string,
  headCommit: string,
): Promise<{ readonly base: string; readonly head: string }> {
  const folder = mkdtempSync(join(tmpdir(), "recorded-size-"));
  const measurement: Measurement = { git, fallow, folder };
  try {
    const baseTree = await checkoutTree(measurement, baseCommit, "base");
    const headTree = await checkoutTree(measurement, headCommit, "head");
    const settingsFile = await baseSettingsFile(
      measurement,
      baseCommit,
      baseTree,
    );
    return {
      base: await measureTree(measurement, baseCommit, baseTree, settingsFile),
      head: await measureTree(measurement, headCommit, headTree, settingsFile),
    };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
