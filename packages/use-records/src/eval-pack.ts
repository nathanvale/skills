import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { EvalResult } from "./eval-result.ts";
import { parseEvalResult } from "./eval-result.ts";
import { compareText } from "./patterns-join.ts";
import type { RecordFiles } from "./record-log.ts";
import { errorCode, recordLog } from "./record-log.ts";
import type { TrialPackCase } from "./trial-report.ts";
import {
  gapKinds,
  recordMaxBytes,
  ruleId,
  skillName,
} from "./use-record-types.ts";

type RefusedEvalResult = {
  readonly caseId: string;
  readonly file: string;
  readonly problem: "unparseable" | "unknown-format" | "oversized";
  readonly field?: string;
};

type EvalPackReading = {
  readonly packRoot: string;
  readonly cases: readonly TrialPackCase[];
  readonly refusedResults: readonly RefusedEvalResult[];
};

const gapKindSet: ReadonlySet<string> = new Set(gapKinds);

type CaseIdentity = {
  readonly signature: string | null;
  readonly skill: string;
  readonly rule: string;
};

function identityFromFolderName(folderName: string): CaseIdentity | null {
  const parts = folderName.split("--");
  if (parts.length < 2) return null;
  const parsedSkill = skillName(parts[0] ?? "");
  const parsedRule = ruleId(parts[1] ?? "");
  if (!parsedSkill.ok || !parsedRule.ok) return null;
  const rawGap = parts[2];
  const signature =
    parts.length === 3 && rawGap !== undefined && gapKindSet.has(rawGap)
      ? `${parsedSkill.value.value}:${parsedRule.value.value}:${rawGap}`
      : null;
  return {
    signature,
    skill: parsedSkill.value.value,
    rule: parsedRule.value.value,
  };
}

function identityFromAnswerKey(
  folder: string,
  files: RecordFiles,
): CaseIdentity | null {
  try {
    const read = files.readCapped(
      join(folder, "answer-key.json"),
      recordMaxBytes,
    );
    if (read.kind !== "text") return null;
    const raw: unknown = JSON.parse(read.text);
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
      return null;
    const rawSkill: unknown = Reflect.get(raw, "skill");
    const expected: unknown = Reflect.get(raw, "expected");
    if (
      typeof rawSkill !== "string" ||
      typeof expected !== "object" ||
      expected === null ||
      Array.isArray(expected)
    )
      return null;
    const rawRule: unknown = Reflect.get(expected, "rule");
    const rawGap: unknown = Reflect.get(expected, "gap");
    if (typeof rawRule !== "string") return null;
    const parsedSkill = skillName(rawSkill);
    const parsedRule = ruleId(rawRule);
    if (!parsedSkill.ok || !parsedRule.ok) return null;
    const signature =
      typeof rawGap === "string" && gapKindSet.has(rawGap)
        ? `${parsedSkill.value.value}:${parsedRule.value.value}:${rawGap}`
        : null;
    return {
      signature,
      skill: parsedSkill.value.value,
      rule: parsedRule.value.value,
    };
  } catch {
    return null;
  }
}

function isRegularNonSymlink(path: string): boolean {
  try {
    const stats = lstatSync(path);
    return !stats.isSymbolicLink() && stats.isFile();
  } catch {
    return false;
  }
}

function isRealDirectory(path: string): boolean {
  try {
    const stats = lstatSync(path);
    return !stats.isSymbolicLink() && stats.isDirectory();
  } catch {
    return false;
  }
}

function readResultsFolder(
  resultsDir: string,
  caseId: string,
  prefix: string,
  files: RecordFiles,
): {
  readonly results: readonly EvalResult[];
  readonly refused: readonly RefusedEvalResult[];
} {
  if (!isRealDirectory(resultsDir)) return { results: [], refused: [] };
  const safeFiles: RecordFiles = {
    ...files,
    readCapped: (path, maxBytes) => {
      if (!isRegularNonSymlink(path)) {
        throw new Error("Path is not a regular unlinked file.");
      }
      return files.readCapped(path, maxBytes);
    },
  };
  const listing = recordLog({
    root: resultsDir,
    format: () => "",
    parse: parseEvalResult,
    maxBytes: recordMaxBytes,
    files: safeFiles,
  }).list();
  if (listing.kind === "missing") return { results: [], refused: [] };
  return {
    results: listing.records.map((entry) => entry.record),
    refused: listing.refused.map((entry) => ({
      caseId,
      file: `${prefix}${entry.name}`,
      problem: entry.problem,
      ...(entry.field === undefined ? {} : { field: entry.field }),
    })),
  };
}

function listSubfolders(root: string): readonly string[] {
  try {
    return readdirSync(root)
      .filter(
        (name) => !name.startsWith(".") && isRealDirectory(join(root, name)),
      )
      .toSorted(compareText);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return [];
    throw error;
  }
}

export function readEvalPack(
  packRoot: string,
  files: RecordFiles,
): EvalPackReading {
  const resolvedRoot = realpathSync(packRoot);
  const cases: TrialPackCase[] = [];
  const refusedResults: RefusedEvalResult[] = [];
  for (const name of listSubfolders(resolvedRoot)) {
    const folder = join(resolvedRoot, name);
    const identity =
      identityFromAnswerKey(folder, files) ?? identityFromFolderName(name);
    if (identity === null) continue;
    const primary = readResultsFolder(
      join(folder, "results"),
      name,
      "results/",
      files,
    );
    const sibling = readResultsFolder(
      join(folder, "sibling", "results"),
      name,
      "sibling/results/",
      files,
    );
    refusedResults.push(...primary.refused, ...sibling.refused);
    cases.push({
      caseId: name,
      signature: identity.signature,
      skill: identity.skill,
      rule: identity.rule,
      trials: primary.results,
      siblingTrials: sibling.results,
    });
  }
  return { packRoot: resolvedRoot, cases, refusedResults };
}
