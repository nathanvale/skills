import type { GitRunner } from "./git-commits.ts";
import { compareText } from "./patterns-join.ts";
import { ruleLinesIn } from "./rule-ledger.ts";
import type { RuleId, Sha, SkillName } from "./use-record-types.ts";

const ruleFiles = new Set(["SKILL.md", "review-checklist.md", "situations.md"]);

function isSkillRulePath(path: string, skill: SkillName): boolean {
  const parts = path.split("/");
  if (parts.length !== 4) return false;
  return (
    parts[0] === "skills" &&
    parts[2] === skill.value &&
    ruleFiles.has(parts[3] ?? "")
  );
}

async function ruleFilePathsAtCommit(
  git: GitRunner,
  commit: Sha,
  skill: SkillName,
): Promise<readonly string[]> {
  const listed = await git([
    "ls-tree",
    "-r",
    "--name-only",
    commit.value,
    "--",
    "skills",
  ]);
  if (!listed.ok) return [];
  return listed.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => isSkillRulePath(line, skill))
    .toSorted(compareText);
}

async function ruleTextAtCommit(options: {
  readonly git: GitRunner;
  readonly commit: Sha;
  readonly skill: SkillName;
  readonly rule: RuleId;
}): Promise<string | null> {
  const paths = await ruleFilePathsAtCommit(
    options.git,
    options.commit,
    options.skill,
  );
  for (const path of paths) {
    const shown = await options.git([
      "show",
      `${options.commit.value}:${path}`,
    ]);
    if (!shown.ok) continue;
    const match = ruleLinesIn(shown.stdout).find(
      (entry) => entry.id === options.rule.value,
    );
    if (match !== undefined) return match.text;
  }
  return null;
}

export async function ruleChangedBetween(options: {
  readonly git: GitRunner;
  readonly oldCommit: Sha;
  readonly newCommit: Sha;
  readonly skill: SkillName;
  readonly rule: RuleId;
}): Promise<boolean> {
  const [oldText, newText] = await Promise.all([
    ruleTextAtCommit({
      git: options.git,
      commit: options.oldCommit,
      skill: options.skill,
      rule: options.rule,
    }),
    ruleTextAtCommit({
      git: options.git,
      commit: options.newCommit,
      skill: options.skill,
      rule: options.rule,
    }),
  ]);
  return oldText !== newText;
}
