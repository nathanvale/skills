import { afterAll, beforeAll } from "bun:test";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { repositoryRoot, testFolder } from "@repo/test-support";
import { git } from "./git-fixture.ts";

const turboMilliseconds = 60_000;
const installMilliseconds = 120_000;
const turboBin = join(repositoryRoot(), "node_modules", ".bin", "turbo");
const summaryLine = /Summary:\s+(\S+\.json)/;

export type RepositoryCopy = {
  readonly folder: string;
  readonly root: string;
  readonly baseline: string;
};

export type ProcessOutcome = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

export type TaskRow = {
  readonly taskId: string;
  readonly hash: string;
  readonly cacheStatus: string;
  readonly noOp: boolean;
};

export type TaskRows = ReadonlyMap<string, TaskRow>;

type Environment = Readonly<Record<string, string | undefined>>;

function trackedAndUntrackedFiles(): string[] {
  const root = repositoryRoot();
  return git(root, "ls-files", "-co", "--exclude-standard", "-z")
    .split("\0")
    .filter(
      (path) =>
        path !== "" &&
        lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined,
    );
}

function copyEntry(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  if (lstatSync(from).isSymbolicLink()) symlinkSync(readlinkSync(from), to);
  else copyFileSync(from, to);
}

export function repositoryCopy(prefix: string): RepositoryCopy {
  const folder = testFolder(prefix);
  const root = join(folder, "repository");
  const files = trackedAndUntrackedFiles();
  for (const path of files)
    copyEntry(join(repositoryRoot(), path), join(root, path));
  const pathspec = join(folder, "baseline-paths");
  writeFileSync(pathspec, files.join("\0"));
  git(root, "init", "--quiet", "--initial-branch=main");
  git(root, "add", `--pathspec-from-file=${pathspec}`, "--pathspec-file-nul");
  git(root, "commit", "--quiet", "--no-verify", "-m", "baseline");
  return { folder, root, baseline: git(root, "rev-parse", "HEAD") };
}

export function copyForSuite(prefix: string): () => RepositoryCopy {
  let copy: RepositoryCopy | undefined;
  beforeAll(() => {
    copy = repositoryCopy(prefix);
  });
  afterAll(() => {
    if (copy !== undefined)
      rmSync(copy.folder, { recursive: true, force: true });
  });
  return () => {
    if (copy === undefined)
      throw new Error(`The ${prefix} repository copy was not made.`);
    return copy;
  };
}

export function commitPaths(
  root: string,
  message: string,
  paths: readonly string[],
): string {
  git(root, "add", "--", ...paths);
  git(root, "commit", "--quiet", "--no-verify", "-m", message);
  return git(root, "rev-parse", "HEAD");
}

export function jsonObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export function rewriteJson(
  root: string,
  path: string,
  change: (value: Record<string, unknown>) => Record<string, unknown>,
): void {
  const file = join(root, path);
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(
    file,
    `${JSON.stringify(change(jsonObject(parsed)), null, 2)}\n`,
  );
}

function childEnvironment(extra: Environment): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env))
    if (value !== undefined && !name.startsWith("TURBO_")) merged[name] = value;
  for (const [name, value] of Object.entries(extra))
    if (value === undefined) Reflect.deleteProperty(merged, name);
    else merged[name] = value;
  merged.TURBO_TELEMETRY_DISABLED = "1";
  merged.TURBO_NO_UPDATE_NOTIFIER = "1";
  return merged;
}

function spawnBounded(
  command: readonly string[],
  cwd: string,
  env: Record<string, string>,
  limitMilliseconds: number,
): ProcessOutcome {
  const child = Bun.spawnSync([...command], {
    cwd,
    env,
    stdout: "pipe",
    stderr: "pipe",
    timeout: limitMilliseconds,
    killSignal: "SIGKILL",
  });
  if (child.exitedDueToTimeout)
    throw new Error(
      `${command.join(" ")} did not exit within ${limitMilliseconds} ms in ${cwd}.`,
    );
  return {
    exitCode: child.exitCode ?? 1,
    stdout: child.stdout.toString(),
    stderr: child.stderr.toString(),
  };
}

function turbo(
  root: string,
  args: readonly string[],
  env: Environment = {},
): ProcessOutcome {
  return spawnBounded(
    [turboBin, ...args],
    root,
    childEnvironment(env),
    turboMilliseconds,
  );
}

export function installDependencies(root: string): void {
  const outcome = spawnBounded(
    [process.execPath, "install", "--frozen-lockfile"],
    root,
    childEnvironment({}),
    installMilliseconds,
  );
  if (outcome.exitCode !== 0)
    throw new Error(
      `bun install --frozen-lockfile exited ${outcome.exitCode} in ${root}: ${outcome.stderr}`,
    );
}

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? Reflect.get(value, key)
    : undefined;
}

function taskRows(report: unknown, source: string): TaskRows {
  const tasks = field(report, "tasks");
  if (!Array.isArray(tasks)) throw new Error(`${source} holds no tasks array.`);
  return new Map(
    tasks.map((task: unknown) => {
      const taskId = String(field(task, "taskId"));
      return [
        taskId,
        {
          taskId,
          hash: String(field(task, "hash")),
          cacheStatus: String(field(field(task, "cache"), "status")),
          noOp: field(task, "command") === "<NONEXISTENT>",
        },
      ];
    }),
  );
}

export function dryRun(
  root: string,
  args: readonly string[],
  env: Environment = {},
): TaskRows {
  const outcome = turbo(root, ["run", ...args, "--dry=json"], env);
  if (outcome.exitCode !== 0)
    throw new Error(
      `turbo run ${args.join(" ")} --dry=json exited ${outcome.exitCode}: ${outcome.stderr}`,
    );
  return taskRows(JSON.parse(outcome.stdout), "turbo --dry=json output");
}

export function summarizedRun(
  root: string,
  args: readonly string[],
  env: Environment = {},
): { readonly outcome: ProcessOutcome; readonly tasks: TaskRows } {
  const outcome = turbo(
    root,
    ["run", ...args, "--summarize", "--output-logs=errors-only"],
    env,
  );
  const summary = summaryLine.exec(outcome.stdout)?.[1];
  if (outcome.exitCode !== 0 || summary === undefined)
    throw new Error(
      `turbo run ${args.join(" ")} --summarize exited ${outcome.exitCode} in ${root}: ${outcome.stdout}${outcome.stderr}`,
    );
  return {
    outcome,
    tasks: taskRows(JSON.parse(readFileSync(summary, "utf8")), summary),
  };
}
