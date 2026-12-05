import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import { blameLinesAt, parseFixDiff } from "./git-blame.ts";
import type {
  Commits,
  LineNumber,
  Sha,
  SourceFile,
  StampedCommit,
} from "./use-record.ts";
import { sha } from "./use-record.ts";

export type GitRunResult =
  | { readonly ok: true; readonly stdout: string }
  | {
      readonly ok: false;
      readonly kind: "exit";
      readonly exitCode: number;
      readonly stderr: string;
    }
  | {
      readonly ok: false;
      readonly kind: "unavailable";
      readonly detail: string;
    };

export type GitRunner = (args: readonly string[]) => Promise<GitRunResult>;

type StampResult =
  | { readonly ok: true; readonly commits: Commits }
  | {
      readonly ok: false;
      readonly kind: "ambiguous" | "malformed";
      readonly raw: string;
    };

type ResolvedBase =
  | { readonly kind: "sha"; readonly sha: Sha }
  | { readonly kind: "unknown" }
  | {
      readonly kind: "invalid";
      readonly reason: "ambiguous" | "malformed";
    };

const gitTimeoutMilliseconds = 5_000;
const gitOutputLimitBytes = 1_048_576;
const gitShutdownMilliseconds = 2_000;
const scrubbedGitVariables = [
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
const quietGitSettings = [
  "LC_ALL=C",
  "GIT_OPTIONAL_LOCKS=0",
  "GIT_NO_LAZY_FETCH=1",
  "GIT_TERMINAL_PROMPT=0",
  "GIT_NO_REPLACE_OBJECTS=1",
] as const;

function errorDetail(error: unknown): string {
  const code: unknown =
    typeof error === "object" && error !== null
      ? Reflect.get(error, "code")
      : undefined;
  return typeof code === "string" ? code : String(error);
}

export function gitRunnerFor(
  programs: ProgramsCapability,
  parsePath: (value: string) => ParsedPath,
  cwd: string,
  gitPath: string | null,
  envPath: string | null,
): GitRunner {
  if (gitPath === null || envPath === null)
    return () =>
      Promise.resolve({ ok: false, kind: "unavailable", detail: "ENOENT" });
  const executable = parsePath(envPath);
  const envPrefix = [
    ...scrubbedGitVariables.flatMap((name) => ["-u", name]),
    ...quietGitSettings,
    gitPath,
  ];
  return async (args) => {
    try {
      const result = await programs.inspect({
        executable,
        args: [
          ...envPrefix,
          "--no-pager",
          "-c",
          "core.pager=cat",
          "-c",
          "credential.helper=",
          "-c",
          "color.ui=false",
          "-C",
          cwd,
          ...args,
        ],
        timeoutMilliseconds: gitTimeoutMilliseconds,
        outputLimitBytes: gitOutputLimitBytes,
        shutdownMilliseconds: gitShutdownMilliseconds,
      });
      const details = programDetails(result);
      if (details?.timedOut === true)
        return { ok: false, kind: "unavailable", detail: "timeout" };
      if (details !== undefined && details.signal !== null)
        return {
          ok: false,
          kind: "unavailable",
          detail: String(details.signal),
        };
      if (result.outputTruncated)
        return { ok: false, kind: "unavailable", detail: "output-truncated" };
      if (result.exitCode === 0 && result.terminationConfirmed)
        return { ok: true, stdout: result.stdout };
      return {
        ok: false,
        kind: "exit",
        exitCode: result.exitCode ?? 1,
        stderr: result.stderr,
      };
    } catch (error) {
      return { ok: false, kind: "unavailable", detail: errorDetail(error) };
    }
  };
}

function parseShaLines(stdout: string): readonly Sha[] | null {
  const trimmed = stdout.trim();
  if (trimmed === "") return [];
  const commits: Sha[] = [];
  for (const line of trimmed.split("\n")) {
    const parsed = sha(line.trim());
    if (!parsed.ok) return null;
    commits.push(parsed.value);
  }
  return commits;
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

const introducedByShaPattern = /^[0-9a-f]{4,40}$/i;

function isValidIntroducedBySha(value: string): boolean {
  return introducedByShaPattern.test(value);
}

function isInvalidBaseSyntax(base: string): boolean {
  return (
    base.startsWith("-") ||
    /\s/.test(base) ||
    hasControlCharacter(base) ||
    base.includes("..") ||
    base.includes(":") ||
    /[?*[\]\\]/.test(base)
  );
}

async function headCommit(git: GitRunner): Promise<Sha | null> {
  const inside = await git(["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok || inside.stdout.trim() !== "true") return null;
  const branch = await git(["symbolic-ref", "--quiet", "HEAD"]);
  if (!branch.ok) return null;
  const head = await git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  if (!head.ok) return null;
  const parsed = sha(head.stdout.trim());
  return parsed.ok ? parsed.value : null;
}

async function resolveBaseCommit(
  base: string,
  git: GitRunner,
): Promise<ResolvedBase> {
  const resolved = await git(["rev-parse", "--verify", `${base}^{commit}`]);
  if (!resolved.ok) {
    if (resolved.kind === "unavailable") return { kind: "unknown" };
    const stderr = resolved.stderr.toLowerCase();
    if (stderr.includes("ambiguous"))
      return { kind: "invalid", reason: "ambiguous" };
    if (stderr.includes("expected commit type"))
      return { kind: "invalid", reason: "malformed" };
    return { kind: "unknown" };
  }
  const parsed = sha(resolved.stdout.trim());
  return parsed.ok ? { kind: "sha", sha: parsed.value } : { kind: "unknown" };
}

export async function stampBuildCommits(
  base: string | null,
  git: GitRunner,
): Promise<StampResult> {
  if (base === null || base.length === 0)
    return { ok: true, commits: "unknown" };
  if (isInvalidBaseSyntax(base))
    return { ok: false, kind: "malformed", raw: base };
  const headSha = await headCommit(git);
  if (headSha === null) return { ok: true, commits: "unknown" };
  const resolved = await resolveBaseCommit(base, git);
  if (resolved.kind === "unknown") return { ok: true, commits: "unknown" };
  if (resolved.kind === "invalid")
    return { ok: false, kind: resolved.reason, raw: base };
  if (resolved.sha.value === headSha.value) return { ok: true, commits: [] };
  const ancestor = await git([
    "merge-base",
    "--is-ancestor",
    resolved.sha.value,
    headSha.value,
  ]);
  if (!ancestor.ok) return { ok: true, commits: "unknown" };
  const listed = await git([
    "rev-list",
    "--first-parent",
    `${resolved.sha.value}..${headSha.value}`,
  ]);
  if (!listed.ok) return { ok: true, commits: "unknown" };
  const commits = parseShaLines(listed.stdout);
  return commits === null
    ? { ok: true, commits: "unknown" }
    : { ok: true, commits };
}

export async function stampReviewCommit(
  git: GitRunner,
): Promise<StampedCommit> {
  return (await headCommit(git)) ?? "unknown";
}

export async function blameReviewFinding(
  file: SourceFile,
  line: LineNumber,
  git: GitRunner,
): Promise<StampedCommit> {
  const headSha = await headCommit(git);
  if (headSha === null) return "unknown";
  return blameLinesAt(
    headSha,
    [{ file: file.value, ranges: [[line.value, line.value]] }],
    git,
  );
}

type FixStampResult =
  | {
      readonly ok: true;
      readonly fixedIn: StampedCommit;
      readonly file: SourceFile | "unknown";
      readonly line: LineNumber | "unknown";
      readonly introducedBy: StampedCommit;
    }
  | {
      readonly ok: false;
      readonly kind: "ambiguous" | "malformed" | "self-commit" | "stamped";
      readonly raw: string;
    };

async function firstParentCommit(git: GitRunner): Promise<Sha | null> {
  const parent = await git([
    "rev-parse",
    "--verify",
    "--quiet",
    "HEAD^1^{commit}",
  ]);
  if (!parent.ok) return null;
  const parsed = sha(parent.stdout.trim());
  return parsed.ok ? parsed.value : null;
}

type ExplicitIntroduced =
  | { readonly ok: true; readonly value: StampedCommit | null }
  | {
      readonly ok: false;
      readonly kind: "ambiguous" | "malformed" | "self-commit";
      readonly raw: string;
    };

async function resolveExplicitIntroducedBy(
  raw: string | null,
  headSha: Sha,
  git: GitRunner,
): Promise<ExplicitIntroduced> {
  if (raw === null) return { ok: true, value: null };
  const resolved = await resolveBaseCommit(raw, git);
  if (resolved.kind === "invalid")
    return { ok: false, kind: resolved.reason, raw };
  if (resolved.kind === "sha" && resolved.sha.value === headSha.value)
    return { ok: false, kind: "self-commit", raw };
  return {
    ok: true,
    value: resolved.kind === "sha" ? resolved.sha : "unknown",
  };
}

async function fallbackFixStamp(
  fixedIn: Sha,
  file: SourceFile | "unknown",
  line: LineNumber | "unknown",
  introducedByRaw: string | null,
  git: GitRunner,
): Promise<FixStampResult> {
  const explicit = await resolveExplicitIntroducedBy(
    introducedByRaw,
    fixedIn,
    git,
  );
  if (!explicit.ok) return explicit;
  return {
    ok: true,
    fixedIn,
    file,
    line,
    introducedBy: explicit.value ?? "unknown",
  };
}

export async function stampFixFinding(
  introducedByRaw: string | null,
  git: GitRunner,
): Promise<FixStampResult> {
  if (introducedByRaw !== null && !isValidIntroducedBySha(introducedByRaw))
    return { ok: false, kind: "malformed", raw: introducedByRaw };

  const headSha = await headCommit(git);
  if (headSha === null)
    return {
      ok: true,
      fixedIn: "unknown",
      file: "unknown",
      line: "unknown",
      introducedBy: "unknown",
    };

  const parentSha = await firstParentCommit(git);
  if (parentSha === null)
    return fallbackFixStamp(
      headSha,
      "unknown",
      "unknown",
      introducedByRaw,
      git,
    );

  const diffed = await git([
    "-c",
    "core.quotePath=false",
    "-c",
    "diff.mnemonicPrefix=false",
    "-c",
    "diff.noprefix=false",
    "diff",
    "--unified=0",
    "--inter-hunk-context=0",
    "--no-color",
    "--no-ext-diff",
    parentSha.value,
    headSha.value,
  ]);
  if (!diffed.ok)
    return fallbackFixStamp(
      headSha,
      "unknown",
      "unknown",
      introducedByRaw,
      git,
    );

  const parsed = parseFixDiff(diffed.stdout);
  const blamed = await blameLinesAt(parentSha, parsed.targets, git);
  if (blamed !== "unknown") {
    if (introducedByRaw !== null)
      return { ok: false, kind: "stamped", raw: introducedByRaw };
    return {
      ok: true,
      fixedIn: headSha,
      file: parsed.file,
      line: parsed.line,
      introducedBy: blamed,
    };
  }

  return fallbackFixStamp(
    headSha,
    parsed.file,
    parsed.line,
    introducedByRaw,
    git,
  );
}
