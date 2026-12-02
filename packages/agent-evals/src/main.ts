import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { formatComparison } from "./compare.ts";
import { parseRemoteOutput, remoteScript } from "./remote-script.ts";
import {
  looksLikeSha,
  melbourneDate,
  refSlug,
  shaFromLsRemote,
} from "./refs.ts";
import {
  type AttemptResult,
  type RunResult,
  scoreAttempt,
  totalsOf,
} from "./score.ts";
import { formatTable } from "./table.ts";
import { selectTasks } from "./tasks/suite.ts";

type RunOptions = {
  readonly ref: string;
  readonly host: string;
  readonly model: string;
  readonly repo: string;
  readonly repeat: number;
  readonly tasks: readonly string[];
  readonly out: string | null;
};

const usage = [
  "usage:",
  "  bun run evals [--ref <tag|branch|sha>] [--task <name>]... [--repeat <n>] [--host <ssh host>] [--model <model>] [--repo <url>] [--out <file>]",
  "  bun run evals:compare <before.json> <after.json>",
  "",
].join("\n");

const resultsFolder = join(import.meta.dir, "..", "results");

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function run(command: readonly string[]): {
  code: number;
  out: string;
  err: string;
} {
  const child = Bun.spawnSync([...command], { stdout: "pipe", stderr: "pipe" });
  return {
    code: child.exitCode,
    out: child.stdout.toString(),
    err: child.stderr.toString(),
  };
}

function flagValue(
  args: readonly string[],
  index: number,
  flag: string,
): string {
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--"))
    fail(`${flag} needs a value.\n${usage}`);
  return value;
}

function parseRunOptions(args: readonly string[]): RunOptions {
  const options = {
    ref: "main",
    host: "mac-mini",
    model: "claude-sonnet-5-5",
    repo: "https://github.com/nathanvale/skills",
    repeat: 2,
    tasks: [] as string[],
    out: null as string | null,
  };
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index] ?? "";
    const value = flagValue(args, index, flag);
    if (flag === "--ref") options.ref = value;
    else if (flag === "--host") options.host = value;
    else if (flag === "--model") options.model = value;
    else if (flag === "--repo") options.repo = value;
    else if (flag === "--out") options.out = value;
    else if (flag === "--task") options.tasks.push(value);
    else if (flag === "--repeat") {
      const repeat = Number(value);
      if (!Number.isInteger(repeat) || repeat < 1)
        fail(`--repeat needs a whole number of 1 or more, not ${value}.`);
      options.repeat = repeat;
    } else fail(`Unknown option ${flag}.\n${usage}`);
  }
  return options;
}

function resolveCommit(repo: string, ref: string): string {
  const listing = run(["git", "ls-remote", repo]);
  if (listing.code !== 0)
    fail(
      `git ls-remote ${repo} failed: ${listing.err.trim()}. Repair: check network access and the --repo value.`,
    );
  const remote = shaFromLsRemote(listing.out, ref);
  if (remote !== null) return remote;
  if (/^[0-9a-f]{40}$/.test(ref)) return ref;
  if (looksLikeSha(ref)) {
    const local = run([
      "git",
      "rev-parse",
      "--verify",
      "--quiet",
      `${ref}^{commit}`,
    ]);
    if (local.code === 0) return local.out.trim();
  }
  return fail(
    `Could not resolve ref ${JSON.stringify(ref)} to a commit on ${repo}. Repair: pass a pushed tag, branch or full sha.`,
  );
}

function shortHost(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\.local$/, "");
}

function requireRemoteHost(host: string): void {
  if (["", "localhost", "127.0.0.1", "local"].includes(host))
    fail(
      `Refusing to run evals on ${JSON.stringify(host)}: the suite runs only on a remote host. Repair: pass --host <ssh host>.`,
    );
  const probe = run([
    "ssh",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=15",
    host,
    "hostname",
  ]);
  if (probe.code !== 0)
    fail(
      `Cannot reach ${host} over ssh (exit ${probe.code}): ${probe.err.trim()}. Repair: check the host is up and ssh ${host} works; there is no local fallback.`,
    );
  if (shortHost(probe.out) === shortHost(hostname()))
    fail(
      `Refusing to run evals: ssh ${host} lands on this machine (${probe.out.trim()}). Repair: pass a remote --host.`,
    );
}

function outputPath(
  options: RunOptions,
  commit: string,
  startedAt: Date,
): string {
  if (options.out !== null) return options.out;
  const stem = `${melbourneDate(startedAt)}-${refSlug(options.ref, commit)}`;
  mkdirSync(resultsFolder, { recursive: true });
  for (let suffix = 1; ; suffix += 1) {
    const candidate = join(
      resultsFolder,
      suffix === 1 ? `${stem}.json` : `${stem}-${suffix}.json`,
    );
    if (!existsSync(candidate)) return candidate;
  }
}

async function runAttempt(host: string, script: string) {
  const started = performance.now();
  const child = Bun.spawn(["ssh", "-o", "BatchMode=yes", host, "bash -s"], {
    stdin: new TextEncoder().encode(script),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, wallSeconds: (performance.now() - started) / 1000 };
}

function tasksOrFail(names: readonly string[]) {
  try {
    return selectTasks(names);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

async function runSuite(args: readonly string[]): Promise<void> {
  const options = parseRunOptions(args);
  const tasks = tasksOrFail(options.tasks);
  const commit = resolveCommit(options.repo, options.ref);
  requireRemoteHost(options.host);
  const startedAt = new Date();
  const path = outputPath(options, commit, startedAt);
  const attempts: AttemptResult[] = [];
  const snapshot = (): RunResult => ({
    schemaVersion: 1,
    ref: options.ref,
    commit,
    model: options.model,
    host: options.host,
    repo: options.repo,
    repeat: options.repeat,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    tasks: attempts,
    totals: totalsOf(attempts),
  });
  for (const task of tasks)
    for (let attempt = 1; attempt <= options.repeat; attempt += 1) {
      process.stderr.write(
        `agent-evals: ${task.name} attempt ${attempt} on ${options.host} at ${commit.slice(0, 7)}\n`,
      );
      const script = remoteScript(task, {
        repo: options.repo,
        commit,
        model: options.model,
      });
      const { stdout, wallSeconds } = await runAttempt(options.host, script);
      const scored = scoreAttempt({
        task,
        attempt,
        outcome: parseRemoteOutput(stdout),
        wallSeconds,
      });
      attempts.push(scored);
      writeFileSync(path, `${JSON.stringify(snapshot(), null, 2)}\n`);
      process.stderr.write(
        `agent-evals: ${task.name} attempt ${attempt}: ${scored.status}${scored.cloneRemoved ? "" : " (clone removal not confirmed)"}\n`,
      );
    }
  process.stdout.write(formatTable(snapshot()));
  process.stdout.write(`results: ${path}\n`);
}

function isRunResult(value: unknown): value is RunResult {
  if (typeof value !== "object" || value === null) return false;
  const fields = new Map<string, unknown>(Object.entries(value));
  return (
    fields.get("schemaVersion") === 1 &&
    typeof fields.get("model") === "string" &&
    typeof fields.get("commit") === "string" &&
    Array.isArray(fields.get("tasks"))
  );
}

function readRun(path: string): RunResult {
  if (!existsSync(path)) fail(`No results file at ${path}.`);
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRunResult(value))
    fail(
      `${path} is not an agent-evals results file (schemaVersion 1). Repair: pass a file written by bun run evals.`,
    );
  return value;
}

function compareRuns(args: readonly string[]): void {
  const [beforePath, afterPath, extra] = args;
  if (
    beforePath === undefined ||
    afterPath === undefined ||
    extra !== undefined
  )
    fail(usage);
  try {
    process.stdout.write(
      formatComparison(readRun(beforePath), readRun(afterPath)),
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

const [command, ...rest] = process.argv.slice(2);
if (command === "run") await runSuite(rest);
else if (command === "compare") compareRuns(rest);
else fail(usage);
