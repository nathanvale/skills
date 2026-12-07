import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { skillName } from "./use-record.ts";

const ruleLedgerFile = "rule-ledger.json";
const noneSkill = "none";

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function isRegularDirectory(path: string): boolean {
  const stats = lstatSync(path, { throwIfNoEntry: false });
  return stats !== undefined && stats.isDirectory() && !stats.isSymbolicLink();
}

function hasRegularLedger(skillFolder: string): boolean {
  const stats = lstatSync(join(skillFolder, ruleLedgerFile), {
    throwIfNoEntry: false,
  });
  return stats !== undefined && stats.isFile() && !stats.isSymbolicLink();
}

function childDirectories(folder: string): readonly string[] {
  try {
    return readdirSync(folder)
      .filter((entry) => !entry.startsWith("."))
      .filter((entry) => isRegularDirectory(join(folder, entry)));
  } catch {
    return [];
  }
}

function admitSkill(name: string, found: Set<string>): void {
  if (name === noneSkill) return;
  const parsed = skillName(name);
  if (parsed.ok) found.add(parsed.value.value);
}

export function defaultSkillsRoot(fromDirectory: string): string | null {
  const skillDirectory = dirname(resolve(fromDirectory));
  const parentDirectory = dirname(skillDirectory);
  const grandParentDirectory = dirname(parentDirectory);
  if (basename(grandParentDirectory) === "skills") return grandParentDirectory;
  if (basename(parentDirectory) === "skills") return parentDirectory;
  return null;
}

export function discoverInstalledSkills(
  skillsRoot: string | null,
): readonly string[] {
  if (skillsRoot === null) return [];
  let realRoot: string;
  try {
    realRoot = realpathSync(skillsRoot);
  } catch {
    return [];
  }
  if (!isRegularDirectory(realRoot)) return [];
  const found = new Set<string>();
  for (const entry of childDirectories(realRoot)) {
    const entryPath = join(realRoot, entry);
    if (hasRegularLedger(entryPath)) {
      admitSkill(entry, found);
      continue;
    }
    for (const nested of childDirectories(entryPath)) {
      if (hasRegularLedger(join(entryPath, nested))) admitSkill(nested, found);
    }
  }
  return [...found].toSorted(compareText);
}

export function withNoneSkill(skills: readonly string[]): readonly string[] {
  return [...new Set([...skills, noneSkill])].toSorted(compareText);
}
