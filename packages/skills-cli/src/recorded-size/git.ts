import type { ProgramsCapability } from "agent-cli-kernel";
import type { PathParser, ProgramRun } from "../shared/programs.ts";
import { runProgram } from "../shared/programs.ts";
import type { CountTable } from "./rules.ts";
import { parseRenames, refuse } from "./rules.ts";

const gitMilliseconds = 15_000;
const gitLocationVariables = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_PREFIX",
  "GIT_SUPER_PREFIX",
  "GIT_QUARANTINE_PATH",
];
const quietGitSettings = [
  "GIT_OPTIONAL_LOCKS=0",
  "GIT_NO_LAZY_FETCH=1",
  "GIT_TERMINAL_PROMPT=0",
  "GIT_NO_REPLACE_OBJECTS=1",
];
const gitFailed = "DOMAIN_RECORDED_SIZE_GIT_FAILED";

export type Git = {
  readonly root: string;
  readonly read: (
    args: readonly string[],
    indexFile?: string,
  ) => Promise<ProgramRun>;
  readonly must: (
    args: readonly string[],
    repair: string,
    indexFile?: string,
  ) => Promise<string>;
};

function programOnPath(name: string): string {
  return (
    Bun.which(name) ??
    refuse(
      "DOMAIN_PROGRAM_MISSING",
      `${name} is not on PATH. Repair: install ${name} so it is on PATH, then run this check again.`,
    )
  );
}

export function gitIn(
  programs: ProgramsCapability,
  parsePath: PathParser,
  root: string,
): Git {
  const environment = parsePath(programOnPath("env"));
  const gitPath = programOnPath("git");
  const unset = gitLocationVariables.flatMap((name) => ["-u", name]);
  const read: Git["read"] = (args, indexFile) =>
    runProgram(
      programs,
      environment,
      [
        ...unset,
        ...quietGitSettings,
        ...(indexFile === undefined ? [] : [`GIT_INDEX_FILE=${indexFile}`]),
        gitPath,
        "-C",
        root,
        ...args,
      ],
      gitMilliseconds,
    );
  return {
    root,
    read,
    must: async (args, repair, indexFile) => {
      const ran = await read(args, indexFile);
      if (ran.ok) return ran.stdout;
      return refuse(
        gitFailed,
        `git ${args[0] ?? ""} failed: ${ran.detail}. Repair: ${repair}, then run this check again.`,
      );
    },
  };
}

export async function resolveCommit(git: Git, revision: string) {
  const ran = await git.read([
    "rev-parse",
    "--verify",
    "--quiet",
    `${revision}^{commit}`,
  ]);
  if (ran.ok) return ran.stdout.trim();
  return refuse(
    gitFailed,
    `git cannot resolve commit ${revision}: ${ran.detail}. Repair: fetch ${revision} with full history, then run this check again.`,
  );
}

async function readCommittedFile(
  git: Git,
  revision: string,
  file: string,
): Promise<string | undefined> {
  const listed = await git.read(["ls-tree", revision, "--", file]);
  if (listed.ok && listed.stdout === "") return undefined;
  const shown = await git.read(["show", `${revision}:${file}`]);
  if (listed.ok && shown.ok) return shown.stdout;
  const reason = [listed, shown].flatMap((ran) => (ran.ok ? [] : [ran.detail]));
  return refuse(
    gitFailed,
    `git cannot read ${file} at ${revision}: ${reason.join(" ")}. Repair: run git fsck, or fetch ${revision} with full history, then run this check again.`,
  );
}

export async function readPair(
  git: Git,
  revisions: { readonly base: string; readonly head: string },
  file: string,
  parse: (text: string, revision: string) => CountTable,
): Promise<readonly [CountTable | undefined, CountTable | undefined]> {
  const load = async (revision: string) => {
    const text = await readCommittedFile(git, revision, file);
    return text === undefined ? undefined : parse(text, revision);
  };
  return [await load(revisions.base), await load(revisions.head)];
}

export async function readRenames(
  git: Git,
  baseCommit: string,
  headCommit: string,
): Promise<ReadonlyMap<string, string>> {
  const listed = await git.must(
    [
      "diff",
      "--find-renames",
      "--diff-filter=R",
      "--name-status",
      "--no-ext-diff",
      "--no-textconv",
      "--no-relative",
      "-z",
      baseCommit,
      headCommit,
      "--",
    ],
    `fetch ${baseCommit} and ${headCommit} with full history`,
  );
  return parseRenames(listed);
}
