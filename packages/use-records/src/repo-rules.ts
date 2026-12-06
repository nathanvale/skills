import type { GitRunner } from "./git-commits.ts";
import { compareText } from "./patterns-join.ts";
import { ruleLinesIn } from "./rule-ledger.ts";
import type { CommitPairForCase } from "./trial-report.ts";
import type { RuleId, Sha, SkillName } from "./use-record-types.ts";
import { ruleId, skillName } from "./use-record-types.ts";

export type RepoRulesFailure =
  | {
      readonly ok: false;
      readonly kind: "not-git-repo";
      readonly detail: string;
    }
  | {
      readonly ok: false;
      readonly kind: "commit-missing";
      readonly commit: string;
      readonly detail: string;
    }
  | {
      readonly ok: false;
      readonly kind: "git-failed";
      readonly detail: string;
    };

type ResolvedChangedRules =
  | { readonly ok: true; readonly changed: ReadonlySet<string> }
  | RepoRulesFailure;

type SnapshotResult =
  | { readonly ok: true; readonly rules: ReadonlyMap<string, string> }
  | RepoRulesFailure;

const ruleFiles = new Set(["SKILL.md", "review-checklist.md", "situations.md"]);

type GitFailure = Extract<
  Awaited<ReturnType<GitRunner>>,
  { readonly ok: false }
>;

function describeGitFailure(action: string, result: GitFailure): string {
  if (result.kind === "unavailable") {
    return `git ${action} failed (${result.detail}).`;
  }
  const detail = result.stderr.trim();
  return detail.length > 0
    ? `git ${action} exited ${String(result.exitCode)}: ${detail}`
    : `git ${action} exited ${String(result.exitCode)}.`;
}

function isSkillRulePath(path: string, skill: SkillName): boolean {
  const parts = path.split("/");
  if (parts.length !== 4) return false;
  return (
    parts[0] === "skills" &&
    parts[2] === skill.value &&
    ruleFiles.has(parts[3] ?? "")
  );
}

async function verifyGitRepo(
  git: GitRunner,
): Promise<{ readonly ok: true } | RepoRulesFailure> {
  const check = await git(["rev-parse", "--git-dir"]);
  if (check.ok) return { ok: true };
  if (check.kind === "unavailable") {
    return {
      ok: false,
      kind: "git-failed",
      detail: describeGitFailure("rev-parse --git-dir", check),
    };
  }
  return {
    ok: false,
    kind: "not-git-repo",
    detail: describeGitFailure("rev-parse --git-dir", check),
  };
}

async function verifyCommitExists(
  git: GitRunner,
  commit: Sha,
  verifiedCommits: Set<string>,
): Promise<{ readonly ok: true } | RepoRulesFailure> {
  if (verifiedCommits.has(commit.value)) return { ok: true };
  const verify = await git(["cat-file", "-e", `${commit.value}^{commit}`]);
  if (!verify.ok) {
    if (verify.kind === "unavailable") {
      return {
        ok: false,
        kind: "git-failed",
        detail: describeGitFailure(`cat-file ${commit.value}`, verify),
      };
    }
    return {
      ok: false,
      kind: "commit-missing",
      commit: commit.value,
      detail: `Commit ${commit.value} does not exist in --repo.`,
    };
  }
  verifiedCommits.add(commit.value);
  return { ok: true };
}

async function readSkillRulesSnapshot(
  git: GitRunner,
  commit: Sha,
  skill: SkillName,
  verifiedCommits: Set<string>,
): Promise<SnapshotResult> {
  const verified = await verifyCommitExists(git, commit, verifiedCommits);
  if (!verified.ok) return verified;

  const listed = await git([
    "ls-tree",
    "-r",
    "--name-only",
    commit.value,
    "--",
    "skills",
  ]);
  if (!listed.ok) {
    return {
      ok: false,
      kind: "git-failed",
      detail: describeGitFailure(`ls-tree ${commit.value}`, listed),
    };
  }

  const paths = listed.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => isSkillRulePath(line, skill))
    .toSorted(compareText);

  const rules = new Map<string, string>();
  for (const path of paths) {
    const shown = await git(["show", `${commit.value}:${path}`]);
    if (!shown.ok) {
      return {
        ok: false,
        kind: "git-failed",
        detail: describeGitFailure(`show ${commit.value}:${path}`, shown),
      };
    }
    for (const entry of ruleLinesIn(shown.stdout)) {
      if (!rules.has(entry.id)) {
        rules.set(entry.id, entry.text);
      }
    }
  }
  return { ok: true, rules };
}

async function getSnapshot(
  cache: Map<string, ReadonlyMap<string, string>>,
  verifiedCommits: Set<string>,
  git: GitRunner,
  commit: Sha,
  skill: SkillName,
): Promise<SnapshotResult> {
  const key = `${commit.value}\0${skill.value}`;
  const existing = cache.get(key);
  if (existing !== undefined) return { ok: true, rules: existing };
  const loaded = await readSkillRulesSnapshot(
    git,
    commit,
    skill,
    verifiedCommits,
  );
  if (!loaded.ok) return loaded;
  cache.set(key, loaded.rules);
  return loaded;
}

async function verifyReferencedCommits(
  git: GitRunner,
  commits: readonly Sha[],
  verifiedCommits: Set<string>,
): Promise<{ readonly ok: true } | RepoRulesFailure> {
  for (const commit of commits) {
    const verified = await verifyCommitExists(git, commit, verifiedCommits);
    if (!verified.ok) return verified;
  }
  return { ok: true };
}

export async function resolveChangedRules(
  pairs: readonly CommitPairForCase[],
  git: GitRunner,
  referencedCommits: readonly Sha[] = [],
): Promise<ResolvedChangedRules> {
  const repoCheck = await verifyGitRepo(git);
  if (!repoCheck.ok) return repoCheck;

  const verifiedCommits = new Set<string>();
  const commitsCheck = await verifyReferencedCommits(
    git,
    referencedCommits,
    verifiedCommits,
  );
  if (!commitsCheck.ok) return commitsCheck;

  const cache = new Map<string, ReadonlyMap<string, string>>();
  const changed = new Set<string>();

  for (const pair of pairs) {
    const parsedSkill = skillName(pair.skill);
    const parsedRule = ruleId(pair.rule);
    if (!parsedSkill.ok || !parsedRule.ok) continue;

    const oldSnapshot = await getSnapshot(
      cache,
      verifiedCommits,
      git,
      pair.oldCommit,
      parsedSkill.value,
    );
    if (!oldSnapshot.ok) return oldSnapshot;

    const newSnapshot = await getSnapshot(
      cache,
      verifiedCommits,
      git,
      pair.newCommit,
      parsedSkill.value,
    );
    if (!newSnapshot.ok) return newSnapshot;

    const oldText = oldSnapshot.rules.get(parsedRule.value.value) ?? null;
    const newText = newSnapshot.rules.get(parsedRule.value.value) ?? null;
    if (oldText !== newText) {
      changed.add(`${pair.skill}:${pair.rule}`);
    }
  }
  return { ok: true, changed };
}

export async function ruleChangedBetween(options: {
  readonly git: GitRunner;
  readonly oldCommit: Sha;
  readonly newCommit: Sha;
  readonly skill: SkillName;
  readonly rule: RuleId;
}): Promise<
  { readonly ok: true; readonly changed: boolean } | RepoRulesFailure
> {
  const resolved = await resolveChangedRules(
    [
      {
        skill: options.skill.value,
        rule: options.rule.value,
        oldCommit: options.oldCommit,
        newCommit: options.newCommit,
      },
    ],
    options.git,
  );
  if (!resolved.ok) return resolved;
  return {
    ok: true,
    changed: resolved.changed.has(
      `${options.skill.value}:${options.rule.value}`,
    ),
  };
}
