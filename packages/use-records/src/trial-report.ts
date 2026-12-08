import type { EvalPins, EvalResult } from "./eval-result.ts";
import { findPatterns } from "./patterns.ts";
import type { ReadRecord } from "./patterns-join.ts";
import {
  buildCommitIndex,
  compareText,
  dedupeFindings,
} from "./patterns-join.ts";
import type { CalendarDate } from "./recording-switch.ts";
import { melbourneToday } from "./recording-switch.ts";
import type { Sha } from "./use-record-types.ts";
import type { ArmCounts, UnprovenReason, VerdictRefusal } from "./verdict.ts";
import { verdict } from "./verdict.ts";

export type TrialPackCase = {
  readonly caseId: string;
  readonly signature: string | null;
  readonly skill: string;
  readonly rule: string;
  readonly trials: readonly EvalResult[];
  readonly siblingTrials: readonly EvalResult[];
};

type GapsBySource = {
  readonly build: number;
  readonly review: number;
  readonly fix: number;
  readonly reviewFixOverlap: number;
};

type FixedCaseSummary = {
  readonly caseId: string;
  readonly old: ArmCounts;
  readonly new: ArmCounts;
  readonly sibling: ArmCounts;
};

type FalseAlarmSummary = {
  readonly caseId: string;
  readonly old: ArmCounts;
};

type RedundantCaseSummary = {
  readonly caseId: string;
  readonly noSkill: ArmCounts;
  readonly message: "redundant: the model already applies this rule";
};

type UnprovenCaseSummary = {
  readonly caseId: string;
  readonly reason: UnprovenReason;
  readonly old: ArmCounts;
  readonly new: ArmCounts;
  readonly noSkill: ArmCounts;
  readonly sibling: ArmCounts;
  readonly blockedCases: readonly string[];
};

type TrialReport = {
  readonly from: string;
  readonly until: string;
  readonly k: 5;
  readonly totalRuns: number;
  readonly totalCostUsd: number | null;
  readonly escapes: number;
  readonly matchedEscapes: number;
  readonly gapsBySource: GapsBySource;
  readonly rulesChanged: readonly string[];
  readonly fixedCases: readonly FixedCaseSummary[];
  readonly falseAlarms: readonly FalseAlarmSummary[];
  readonly redundantCases: readonly RedundantCaseSummary[];
  readonly unprovenCases: readonly UnprovenCaseSummary[];
  readonly uncheckedPatterns: readonly string[];
};

export type TrialReportRefusal =
  | ({ readonly caseId: string } & VerdictRefusal)
  | {
      readonly ok: false;
      readonly kind: "invalid-sibling-arm";
      readonly caseId: string;
      readonly arm: "old" | "no-skill";
    };

type TrialReportBuildResult =
  | { readonly ok: true; readonly report: TrialReport }
  | TrialReportRefusal;

type BuildTrialReportInput = {
  readonly from: CalendarDate;
  readonly until: CalendarDate;
  readonly records: readonly ReadRecord[];
  readonly cases: readonly TrialPackCase[];
  readonly changedRules: ReadonlySet<string>;
};

export type CommitPairForCase = {
  readonly skill: string;
  readonly rule: string;
  readonly oldCommit: Sha;
  readonly newCommit: Sha;
};

function filterRecordsInWindow(
  records: readonly ReadRecord[],
  from: CalendarDate,
  until: CalendarDate,
): readonly ReadRecord[] {
  return records.filter((read) => {
    const day = melbourneToday(new Date(read.record.time.value));
    return day.value >= from.value && day.value <= until.value;
  });
}

function countGapsAndEscapes(records: readonly ReadRecord[]): {
  readonly escapes: number;
  readonly matchedEscapes: number;
  readonly gapsBySource: GapsBySource;
} {
  const index = buildCommitIndex(records);
  const deduped = dedupeFindings(records, index);
  let buildGaps = 0;
  let reviewModeGaps = 0;
  for (const read of records) {
    if (read.record.kind !== "build" || read.record.outcome.kind !== "gap")
      continue;
    if (read.record.mode === "review") reviewModeGaps += 1;
    else buildGaps += 1;
  }
  let reviewFindings = 0;
  let matchedEscapes = 0;
  let reviewFixOverlap = 0;
  for (const finding of deduped.active) {
    const hasReview = finding.matchedSources.includes("review");
    const hasFix = finding.matchedSources.includes("fix");
    if (hasReview) reviewFindings += 1;
    if (hasFix) matchedEscapes += 1;
    if (hasReview && hasFix) reviewFixOverlap += 1;
  }
  const noneEscapes = deduped.noneFindings.filter(
    (item) => item.source === "fix",
  ).length;
  const escapes = matchedEscapes + noneEscapes;
  return {
    escapes,
    matchedEscapes,
    gapsBySource: {
      build: buildGaps,
      review: reviewModeGaps + reviewFindings,
      fix: escapes,
      reviewFixOverlap,
    },
  };
}

function firstCommitForArm(
  trials: readonly EvalResult[],
  kind: "old" | "new",
): Sha | null {
  for (const trial of trials) {
    if (trial.arm.kind === kind) return trial.arm.commit;
  }
  return null;
}

export function commitPairsForCases(
  cases: readonly TrialPackCase[],
): readonly CommitPairForCase[] {
  const seen = new Set<string>();
  const pairs: CommitPairForCase[] = [];
  for (const item of cases) {
    const oldCommit = firstCommitForArm(item.trials, "old");
    const newCommit = firstCommitForArm(item.trials, "new");
    if (oldCommit === null || newCommit === null) continue;
    const key = `${item.skill}\0${item.rule}\0${oldCommit.value}\0${newCommit.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push({
      skill: item.skill,
      rule: item.rule,
      oldCommit,
      newCommit,
    });
  }
  return pairs;
}

export function referencedCommitsForCases(
  cases: readonly TrialPackCase[],
): readonly Sha[] {
  const byValue = new Map<string, Sha>();
  for (const item of cases) {
    for (const trial of [...item.trials, ...item.siblingTrials]) {
      if (trial.arm.kind === "old" || trial.arm.kind === "new") {
        byValue.set(trial.arm.commit.value, trial.arm.commit);
      }
    }
  }
  return [...byValue.values()].toSorted((a, b) =>
    compareText(a.value, b.value),
  );
}

type SkillTrial = {
  readonly passed: boolean;
  readonly pins: EvalPins;
  readonly commit: Sha;
};

function skillTrialsForArm(
  trials: readonly EvalResult[],
  kind: "old" | "new",
): readonly SkillTrial[] {
  const result: SkillTrial[] = [];
  for (const trial of trials) {
    if (trial.arm.kind === kind) {
      result.push({
        passed: trial.passed,
        pins: trial.pins,
        commit: trial.arm.commit,
      });
    }
  }
  return result;
}

function regressionCasesFor(
  current: TrialPackCase,
  allCases: readonly TrialPackCase[],
  newCommit: Sha | null,
): readonly {
  readonly caseId: string;
  readonly trials: readonly SkillTrial[];
}[] {
  return allCases
    .filter(
      (other) =>
        other.caseId !== current.caseId && other.skill === current.skill,
    )
    .map((other) => ({
      caseId: other.caseId,
      trials:
        newCommit === null
          ? []
          : skillTrialsForArm(other.trials, "new").filter(
              (trial) => trial.commit.value === newCommit.value,
            ),
    }));
}

function sumRunsAndCost(cases: readonly TrialPackCase[]): {
  readonly totalRuns: number;
  readonly totalCostUsd: number | null;
} {
  let totalRuns = 0;
  let costSum = 0;
  let hasCost = false;
  for (const item of cases) {
    for (const trial of [...item.trials, ...item.siblingTrials]) {
      totalRuns += 1;
      if (trial.costUsd !== undefined) {
        costSum += trial.costUsd;
        hasCost = true;
      }
    }
  }
  return { totalRuns, totalCostUsd: hasCost ? costSum : null };
}

export function buildTrialReport(
  input: BuildTrialReportInput,
): TrialReportBuildResult {
  const windowRecords = filterRecordsInWindow(
    input.records,
    input.from,
    input.until,
  );
  const patternReport = findPatterns(windowRecords, 2);
  const { escapes, matchedEscapes, gapsBySource } =
    countGapsAndEscapes(windowRecords);

  const fixedCases: FixedCaseSummary[] = [];
  const falseAlarms: FalseAlarmSummary[] = [];
  const redundantCases: RedundantCaseSummary[] = [];
  const unprovenCases: UnprovenCaseSummary[] = [];
  const checkedSignatures = new Set<string>();

  for (const item of input.cases) {
    const invalidSibling = item.siblingTrials.find(
      (trial) => trial.arm.kind !== "new",
    );
    if (invalidSibling !== undefined && invalidSibling.arm.kind !== "new") {
      return {
        ok: false,
        kind: "invalid-sibling-arm",
        caseId: item.caseId,
        arm: invalidSibling.arm.kind,
      };
    }
    const oldTrials = skillTrialsForArm(item.trials, "old");
    const newTrials = skillTrialsForArm(item.trials, "new");
    const noSkillTrials = item.trials.filter(
      (trial) => trial.arm.kind === "no-skill",
    );
    const siblingNewTrials = skillTrialsForArm(item.siblingTrials, "new");
    const newCommit = firstCommitForArm(item.trials, "new");
    const judged = verdict({
      oldTrials,
      newTrials,
      noSkillTrials,
      siblingNewTrials,
      otherCasesAtNewCommit: regressionCasesFor(item, input.cases, newCommit),
    });
    if (!judged.ok) {
      return {
        ...judged,
        caseId:
          judged.kind === "excess-trials" && judged.caseId !== undefined
            ? judged.caseId
            : item.caseId,
      };
    }
    const caseVerdict = judged.verdict;
    if (caseVerdict.kind !== "unchecked" && item.signature !== null) {
      checkedSignatures.add(item.signature);
    }
    switch (caseVerdict.kind) {
      case "unchecked":
        break;
      case "fixed":
        fixedCases.push({
          caseId: item.caseId,
          old: caseVerdict.old,
          new: caseVerdict.new,
          sibling: caseVerdict.sibling,
        });
        break;
      case "false-alarm":
        falseAlarms.push({ caseId: item.caseId, old: caseVerdict.old });
        break;
      case "redundant":
        redundantCases.push({
          caseId: item.caseId,
          noSkill: caseVerdict.noSkill,
          message: caseVerdict.message,
        });
        break;
      case "unproven":
        unprovenCases.push({
          caseId: item.caseId,
          reason: caseVerdict.reason,
          old: caseVerdict.old,
          new: caseVerdict.new,
          noSkill: caseVerdict.noSkill,
          sibling: caseVerdict.sibling,
          blockedCases: caseVerdict.blockedCases,
        });
        break;
      default: {
        const unhandled: never = caseVerdict;
        throw new Error(`Unhandled verdict: ${String(unhandled)}`);
      }
    }
  }

  const uncheckedPatterns = patternReport.patterns
    .map((group) => group.signature)
    .filter((signature) => !checkedSignatures.has(signature))
    .toSorted(compareText);
  const { totalRuns, totalCostUsd } = sumRunsAndCost(input.cases);

  return {
    ok: true,
    report: {
      from: input.from.value,
      until: input.until.value,
      k: 5,
      totalRuns,
      totalCostUsd,
      escapes,
      matchedEscapes,
      gapsBySource,
      rulesChanged: [...input.changedRules].toSorted(compareText),
      fixedCases,
      falseAlarms,
      redundantCases,
      unprovenCases,
      uncheckedPatterns,
    },
  };
}

export function formatTrialReportMessage(report: TrialReport): string {
  const costPart =
    report.totalCostUsd === null
      ? ""
      : `, cost $${report.totalCostUsd.toFixed(2)}`;
  const overlapPart =
    report.gapsBySource.reviewFixOverlap === 0
      ? ""
      : ` (${String(report.gapsBySource.reviewFixOverlap)} in both review and fix)`;
  const summary = [
    `Trial report (${report.from} to ${report.until}, k=${String(report.k)}, ${String(report.totalRuns)} runs${costPart}):`,
    `${String(report.escapes)} escapes (${String(report.matchedEscapes)} matched),`,
    `gaps by source build=${String(report.gapsBySource.build)} review=${String(report.gapsBySource.review)} fix=${String(report.gapsBySource.fix)}${overlapPart},`,
    `${String(report.rulesChanged.length)} rules changed,`,
    `${String(report.fixedCases.length)} fixed,`,
    `${String(report.falseAlarms.length)} false alarms,`,
    `${String(report.redundantCases.length)} redundant,`,
    `${String(report.unprovenCases.length)} unproven,`,
    `${String(report.uncheckedPatterns.length)} unchecked patterns.`,
  ].join(" ");
  if (report.redundantCases.length === 0) return summary;
  const redundantList = report.redundantCases
    .map(
      (item) =>
        `${item.caseId} (${String(item.noSkill.passed)}/${String(item.noSkill.total)} no-skill: ${item.message})`,
    )
    .join("; ");
  return `${summary} Redundant candidates for deletion: ${redundantList}.`;
}
