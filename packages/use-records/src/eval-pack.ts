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
  readonly problem:
    | "unparseable"
    | "unknown-format"
    | "oversized"
    | "invalid-sibling-arm";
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

type FolderState = "directory" | "symlink" | "missing" | "other";

function inspectFolder(path: string): FolderState {
  try {
    const stats = lstatSync(path);
    if (stats.isSymbolicLink()) return "symlink";
    return stats.isDirectory() ? "directory" : "other";
  } catch (error) {
    return errorCode(error) === "ENOENT" ? "missing" : "other";
  }
}

function readResultsFolder(options: {
  readonly resultsDir: string;
  readonly caseId: string;
  readonly prefix: string;
  readonly files: RecordFiles;
  readonly requireNewArm: boolean;
}): {
  readonly results: readonly EvalResult[];
  readonly refused: readonly RefusedEvalResult[];
} {
  const { resultsDir, caseId, prefix, files, requireNewArm } = options;
  const state = inspectFolder(resultsDir);
  if (state === "symlink") {
    return {
      results: [],
      refused: [
        {
          caseId,
          file: prefix.replace(/\/$/, ""),
          problem: "unparseable",
          field: "symlink",
        },
      ],
    };
  }
  if (state === "missing") return { results: [], refused: [] };
  if (state !== "directory") {
    return {
      results: [],
      refused: [
        {
          caseId,
          file: prefix.replace(/\/$/, ""),
          problem: "unparseable",
          field: "not-directory",
        },
      ],
    };
  }
  const entries = files.names(resultsDir);
  if (entries === null) return { results: [], refused: [] };
  const unexpected: RefusedEvalResult[] = entries
    .filter(
      (entryName) => !entryName.endsWith(".json") || entryName.startsWith("."),
    )
    .toSorted(compareText)
    .map((entryName) => ({
      caseId,
      file: `${prefix}${entryName}`,
      problem: "unparseable",
      field: "unexpected-entry",
    }));
  const listing = recordLog({
    root: resultsDir,
    format: () => "",
    parse: parseEvalResult,
    maxBytes: recordMaxBytes,
    files,
  }).list();
  if (listing.kind === "missing") return { results: [], refused: unexpected };
  const results: EvalResult[] = [];
  const invalidArms: RefusedEvalResult[] = [];
  for (const entry of listing.records) {
    if (requireNewArm && entry.record.arm.kind !== "new") {
      invalidArms.push({
        caseId,
        file: `${prefix}${entry.name}`,
        problem: "invalid-sibling-arm",
        field: entry.record.arm.kind,
      });
    } else {
      results.push(entry.record);
    }
  }
  return {
    results,
    refused: [
      ...unexpected,
      ...listing.refused.map((entry) => ({
        caseId,
        file: `${prefix}${entry.name}`,
        problem: entry.problem,
        ...(entry.field === undefined ? {} : { field: entry.field }),
      })),
      ...invalidArms,
    ],
  };
}

function listEntries(root: string): readonly string[] {
  try {
    return readdirSync(root)
      .filter((name) => !name.startsWith("."))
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
  for (const name of listEntries(resolvedRoot)) {
    const folder = join(resolvedRoot, name);
    const folderState = inspectFolder(folder);
    if (folderState === "symlink") {
      refusedResults.push({
        caseId: name,
        file: name,
        problem: "unparseable",
        field: "symlink",
      });
      continue;
    }
    if (folderState !== "directory") continue;
    const identity =
      identityFromAnswerKey(folder, files) ?? identityFromFolderName(name);
    if (identity === null) {
      refusedResults.push({
        caseId: name,
        file: name,
        problem: "unparseable",
        field: "case-identity",
      });
      continue;
    }
    const primary = readResultsFolder({
      resultsDir: join(folder, "results"),
      caseId: name,
      prefix: "results/",
      files,
      requireNewArm: false,
    });
    const siblingDir = join(folder, "sibling");
    const siblingState = inspectFolder(siblingDir);
    if (siblingState === "symlink") {
      refusedResults.push(...primary.refused, {
        caseId: name,
        file: "sibling",
        problem: "unparseable",
        field: "symlink",
      });
      continue;
    }
    const sibling =
      siblingState === "directory"
        ? readResultsFolder({
            resultsDir: join(siblingDir, "results"),
            caseId: name,
            prefix: "sibling/results/",
            files,
            requireNewArm: true,
          })
        : { results: [], refused: [] };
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
