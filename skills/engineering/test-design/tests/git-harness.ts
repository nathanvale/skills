import { expect } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  baseEnv,
  entriesIn,
  envelopeOf,
  matching,
  recordsIn,
  runCli,
} from "@repo/use-records/testing";

const cli = join(import.meta.dir, "..", "dist", "cli.mjs");

const cleanArgs = [
  "report",
  "add",
  "--mode",
  "steer",
  "--task-kind",
  "durable-state",
  "--outcome",
  "clean",
  "--pushback",
  "none",
] as const;

function gitEnv(home: string): Record<string, string> {
  return {
    PATH: process.env.PATH ?? "",
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_AUTHOR_NAME: "Test Author",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test Author",
    GIT_COMMITTER_EMAIL: "test@example.com",
    GIT_AUTHOR_DATE: "2026-12-05T00:00:00Z",
    GIT_COMMITTER_DATE: "2026-12-05T00:00:00Z",
  };
}

export function runGit(
  cwd: string,
  home: string,
  args: readonly string[],
  stdin?: string,
  extraEnv: Readonly<Record<string, string>> = {},
): string {
  const ran = Bun.spawnSync(["git", "--no-pager", ...args], {
    cwd,
    env: { ...gitEnv(home), ...extraEnv },
    stdin: stdin === undefined ? "ignore" : Buffer.from(stdin, "utf8"),
    stdout: "pipe",
    stderr: "pipe",
    timeout: 20_000,
  });
  if (ran.exitCode !== 0)
    throw new Error(
      `git ${args.join(" ")} failed (${String(ran.exitCode)}): ${ran.stderr.toString()}`,
    );
  return ran.stdout.toString().trim();
}

export function initRepo(repo: string, home: string): void {
  mkdirSync(repo, { recursive: true });
  runGit(repo, home, ["init", "-b", "main"]);
}

export function commitFile(
  repo: string,
  home: string,
  file: string,
  content: string,
  message: string,
): string {
  const fullPath = join(repo, file);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content);
  runGit(repo, home, ["add", file]);
  runGit(repo, home, ["commit", "-m", message]);
  return runGit(repo, home, ["rev-parse", "HEAD"]);
}

export function inHarness<T>(
  run: (harness: {
    readonly state: string;
    readonly repo: string;
    readonly records: string;
  }) => T,
  prefix = "skills-rt-63-",
): T {
  const root = testFolder(prefix);
  const state = join(root, "state");
  const repo = join(root, "repo");
  mkdirSync(state, { recursive: true });
  mkdirSync(repo, { recursive: true });
  try {
    return run({ state, repo, records: join(state, "test-design", "records") });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export function addRecord(
  state: string,
  cwd: string,
  extraArgs: readonly string[] = [],
  extraEnv: Readonly<Record<string, string>> = {},
): { readonly exitCode: number | null; readonly envelope: unknown } {
  const ran = runCli(cli, [...cleanArgs, ...extraArgs, "--json"], {
    cwd,
    env: { ...baseEnv(state), GIT_CONFIG_NOSYSTEM: "1", ...extraEnv },
  });
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

export function storedCommits(records: string): unknown {
  const [stored, ...others] = recordsIn(records);
  expect(others).toEqual([]);
  if (stored === undefined) throw new Error("Expected one stored record.");
  return Reflect.get(Object(stored.body), "commits");
}

export function fastImportLinear(
  repo: string,
  home: string,
  count: number,
): string[] {
  const lines: string[] = [];
  for (let index = 1; index <= count; index += 1) {
    const stamp = String(1_764_892_800 + index);
    lines.push("commit refs/heads/main");
    lines.push(`mark :${String(index)}`);
    lines.push(`committer Test Author <test@example.com> ${stamp} +0000`);
    const message = `commit ${String(index)}\n`;
    lines.push(`data ${String(Buffer.byteLength(message))}`);
    lines.push(message);
    if (index > 1) lines.push(`from :${String(index - 1)}`);
    lines.push("M 100644 inline counter.txt");
    const body = `${String(index)}\n`;
    lines.push(`data ${String(Buffer.byteLength(body))}`);
    lines.push(body);
  }
  lines.push("done");
  runGit(repo, home, ["fast-import", "--quiet"], `${lines.join("\n")}\n`);
  runGit(repo, home, ["checkout", "-f", "main"]);
  return runGit(repo, home, ["rev-list", "--reverse", "HEAD"]).split("\n");
}

export function expectBaseRefused(
  result: ReturnType<typeof addRecord>,
  source: "--base" | "NATHANVALE_SKILLS_BASE",
  records: string,
  kind: "ambiguous" | "malformed",
  token?: string,
): void {
  const pattern =
    kind === "ambiguous"
      ? new RegExp(`^${source} ${token ?? ""} is ambiguous.*Repair: `)
      : new RegExp(`^${source} .*Repair: `);
  expect(result).toMatchObject({
    exitCode: 3,
    envelope: {
      message: matching(pattern),
      result: {
        causeCode: "DOMAIN_REPORT_BASE_INVALID",
        repairAction: matching(/^Repair: /),
      },
    },
  });
  if (kind === "malformed") {
    expect(String(Reflect.get(Object(result.envelope), "message"))).not.toMatch(
      /ambiguous/i,
    );
  }
  expect(entriesIn(records)).toEqual([]);
}

export function findAmbiguousPrefix(shas: readonly string[]): string | null {
  const seen = new Set<string>();
  for (const commit of shas) {
    const prefix = commit.slice(0, 4);
    if (seen.has(prefix)) return prefix;
    seen.add(prefix);
  }
  return null;
}

export const scrubbedGitVariableCases = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_PREFIX",
  "GIT_SUPER_PREFIX",
  "GIT_QUARANTINE_PATH",
  "GIT_CEILING_DIRECTORIES",
] as const;

type ScrubbedGitVariableCase = (typeof scrubbedGitVariableCases)[number];

export function scrubbedVariableEnv(
  variable: ScrubbedGitVariableCase,
  repo: string,
  otherRepo: string,
): Record<string, string> {
  const values: Readonly<Record<ScrubbedGitVariableCase, string>> = {
    GIT_DIR: join(otherRepo, ".git"),
    GIT_WORK_TREE: otherRepo,
    GIT_INDEX_FILE: join(otherRepo, ".git", "index"),
    GIT_OBJECT_DIRECTORY: join(otherRepo, ".git", "objects"),
    GIT_ALTERNATE_OBJECT_DIRECTORIES: join(otherRepo, ".git", "objects"),
    GIT_COMMON_DIR: join(otherRepo, ".git"),
    GIT_PREFIX: "other-prefix/",
    GIT_SUPER_PREFIX: "super/",
    GIT_QUARANTINE_PATH: join(otherRepo, ".git", "objects"),
    GIT_CEILING_DIRECTORIES: repo,
  };
  return { [variable]: values[variable] };
}

export function binWithOnlyGit(state: string): string {
  const realGit = Bun.which("git");
  if (realGit === null) throw new Error("git is required on PATH.");
  const binOnlyGit = join(state, "bin-only-git");
  mkdirSync(binOnlyGit, { recursive: true });
  symlinkSync(realGit, join(binOnlyGit, "git"));
  return binOnlyGit;
}
