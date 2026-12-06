import type { EvalPins } from "./eval-result.ts";
import type { Sha } from "./use-record-types.ts";

type NoSkillTrialOutcome = {
  readonly passed: boolean;
  readonly pins: EvalPins;
};

type SkillTrialOutcome = {
  readonly passed: boolean;
  readonly pins: EvalPins;
  readonly commit: Sha;
};

type RegressionCaseTrials = {
  readonly caseId: string;
  readonly trials: readonly SkillTrialOutcome[];
};

type VerdictInput = {
  readonly oldTrials: readonly SkillTrialOutcome[];
  readonly newTrials: readonly SkillTrialOutcome[];
  readonly noSkillTrials: readonly NoSkillTrialOutcome[];
  readonly siblingNewTrials: readonly SkillTrialOutcome[];
  readonly otherCasesAtNewCommit: readonly RegressionCaseTrials[];
};

export type ArmCounts = {
  readonly passed: number;
  readonly total: number;
};

export type UnprovenReason =
  | "insufficient-trials"
  | "old-skill-too-strong"
  | "new-skill-failed"
  | "sibling-failed"
  | "missing-regression-results"
  | "regression-failed";

type CaseVerdict =
  | { readonly kind: "unchecked" }
  | {
      readonly kind: "redundant";
      readonly k: 5;
      readonly noSkill: ArmCounts;
      readonly message: "redundant: the model already applies this rule";
    }
  | {
      readonly kind: "false-alarm";
      readonly k: 5;
      readonly old: ArmCounts;
    }
  | {
      readonly kind: "fixed";
      readonly k: 5;
      readonly old: ArmCounts;
      readonly new: ArmCounts;
      readonly sibling: ArmCounts;
    }
  | {
      readonly kind: "unproven";
      readonly k: 5;
      readonly reason: UnprovenReason;
      readonly old: ArmCounts;
      readonly new: ArmCounts;
      readonly noSkill: ArmCounts;
      readonly sibling: ArmCounts;
      readonly blockedCases: readonly string[];
    };

export type VerdictRefusal =
  | {
      readonly ok: false;
      readonly kind: "mixed-pins";
      readonly observedPins: readonly EvalPins[];
    }
  | {
      readonly ok: false;
      readonly kind: "mixed-commits";
      readonly arm: "old" | "new";
      readonly observedCommits: readonly string[];
    }
  | {
      readonly ok: false;
      readonly kind: "excess-trials";
      readonly arm: "old" | "new" | "no-skill" | "sibling" | "regression";
      readonly count: number;
      readonly caseId?: string;
    };

export type VerdictResult =
  | VerdictRefusal
  | {
      readonly ok: true;
      readonly verdict: CaseVerdict;
    };

const requiredTrials = 5 as const;
const redundantPasses = 5;
const falseAlarmMinPasses = 4;
const fixedOldMaxPasses = 1;
const fixedPassCount = 5;
const redundantMessage =
  "redundant: the model already applies this rule" as const;

function pinKey(pins: EvalPins): string {
  return `${pins.model}\0${pins.harness}\0${String(pins.turnLimit.value)}`;
}

function distinctPins(input: VerdictInput): readonly EvalPins[] {
  const seen = new Map<string, EvalPins>();
  const allTrials: readonly NoSkillTrialOutcome[] = [
    ...input.oldTrials,
    ...input.newTrials,
    ...input.noSkillTrials,
    ...input.siblingNewTrials,
    ...input.otherCasesAtNewCommit.flatMap((other) => other.trials),
  ];
  for (const trial of allTrials) {
    const key = pinKey(trial.pins);
    if (!seen.has(key)) seen.set(key, trial.pins);
  }
  return [...seen.values()];
}

function distinctCommits(
  trials: readonly SkillTrialOutcome[],
): readonly string[] {
  const seen = new Set<string>();
  for (const trial of trials) {
    seen.add(trial.commit.value);
  }
  return [...seen];
}

function checkCommits(input: VerdictInput): VerdictRefusal | null {
  const oldCommits = distinctCommits(input.oldTrials);
  if (oldCommits.length > 1) {
    return {
      ok: false,
      kind: "mixed-commits",
      arm: "old",
      observedCommits: oldCommits,
    };
  }
  const newCommits = distinctCommits([
    ...input.newTrials,
    ...input.siblingNewTrials,
    ...input.otherCasesAtNewCommit.flatMap((other) => other.trials),
  ]);
  if (newCommits.length > 1) {
    return {
      ok: false,
      kind: "mixed-commits",
      arm: "new",
      observedCommits: newCommits,
    };
  }
  return null;
}

function checkExcessTrials(input: VerdictInput): VerdictRefusal | null {
  if (input.oldTrials.length > requiredTrials) {
    return {
      ok: false,
      kind: "excess-trials",
      arm: "old",
      count: input.oldTrials.length,
    };
  }
  if (input.newTrials.length > requiredTrials) {
    return {
      ok: false,
      kind: "excess-trials",
      arm: "new",
      count: input.newTrials.length,
    };
  }
  if (input.noSkillTrials.length > requiredTrials) {
    return {
      ok: false,
      kind: "excess-trials",
      arm: "no-skill",
      count: input.noSkillTrials.length,
    };
  }
  if (input.siblingNewTrials.length > requiredTrials) {
    return {
      ok: false,
      kind: "excess-trials",
      arm: "sibling",
      count: input.siblingNewTrials.length,
    };
  }
  for (const other of input.otherCasesAtNewCommit) {
    if (other.trials.length > requiredTrials) {
      return {
        ok: false,
        kind: "excess-trials",
        arm: "regression",
        count: other.trials.length,
        caseId: other.caseId,
      };
    }
  }
  return null;
}

function countArm(trials: readonly NoSkillTrialOutcome[]): ArmCounts {
  let passed = 0;
  for (const trial of trials) {
    if (trial.passed) passed += 1;
  }
  return { passed, total: trials.length };
}

function regressionCheck(others: readonly RegressionCaseTrials[]): {
  readonly reason: UnprovenReason;
  readonly blockedCases: readonly string[];
} | null {
  const missing: string[] = [];
  const failed: string[] = [];
  for (const other of others) {
    const counts = countArm(other.trials);
    if (counts.total !== requiredTrials) {
      missing.push(other.caseId);
    } else if (counts.passed < fixedPassCount) {
      failed.push(other.caseId);
    }
  }
  if (failed.length > 0)
    return { reason: "regression-failed", blockedCases: failed };
  if (missing.length > 0)
    return { reason: "missing-regression-results", blockedCases: missing };
  return null;
}

function unproven(
  reason: UnprovenReason,
  arms: {
    readonly old: ArmCounts;
    readonly new: ArmCounts;
    readonly noSkill: ArmCounts;
    readonly sibling: ArmCounts;
  },
  blockedCases: readonly string[] = [],
): VerdictResult {
  return {
    ok: true,
    verdict: {
      kind: "unproven",
      k: requiredTrials,
      reason,
      old: arms.old,
      new: arms.new,
      noSkill: arms.noSkill,
      sibling: arms.sibling,
      blockedCases,
    },
  };
}

function judgeFix(
  arms: {
    readonly old: ArmCounts;
    readonly new: ArmCounts;
    readonly noSkill: ArmCounts;
    readonly sibling: ArmCounts;
  },
  others: readonly RegressionCaseTrials[],
): VerdictResult {
  if (
    arms.old.total !== requiredTrials ||
    arms.new.total !== requiredTrials ||
    arms.noSkill.total !== requiredTrials ||
    arms.sibling.total !== requiredTrials
  )
    return unproven("insufficient-trials", arms);
  if (arms.old.passed > fixedOldMaxPasses)
    return unproven("old-skill-too-strong", arms);
  if (arms.new.passed < fixedPassCount)
    return unproven("new-skill-failed", arms);
  if (arms.sibling.passed < fixedPassCount)
    return unproven("sibling-failed", arms);
  const regression = regressionCheck(others);
  if (regression !== null)
    return unproven(regression.reason, arms, regression.blockedCases);
  return {
    ok: true,
    verdict: {
      kind: "fixed",
      k: requiredTrials,
      old: arms.old,
      new: arms.new,
      sibling: arms.sibling,
    },
  };
}

export function verdict(input: VerdictInput): VerdictResult {
  const observedPins = distinctPins(input);
  if (observedPins.length > 1) {
    return { ok: false, kind: "mixed-pins", observedPins };
  }
  const commitRefusal = checkCommits(input);
  if (commitRefusal !== null) return commitRefusal;
  const excessRefusal = checkExcessTrials(input);
  if (excessRefusal !== null) return excessRefusal;

  const arms = {
    old: countArm(input.oldTrials),
    new: countArm(input.newTrials),
    noSkill: countArm(input.noSkillTrials),
    sibling: countArm(input.siblingNewTrials),
  };
  if (
    arms.old.total === 0 &&
    arms.new.total === 0 &&
    arms.noSkill.total === 0 &&
    arms.sibling.total === 0
  ) {
    return { ok: true, verdict: { kind: "unchecked" } };
  }
  if (
    arms.noSkill.total === requiredTrials &&
    arms.noSkill.passed === redundantPasses
  ) {
    return {
      ok: true,
      verdict: {
        kind: "redundant",
        k: requiredTrials,
        noSkill: arms.noSkill,
        message: redundantMessage,
      },
    };
  }
  if (
    arms.old.total === requiredTrials &&
    arms.old.passed >= falseAlarmMinPasses
  ) {
    return {
      ok: true,
      verdict: {
        kind: "false-alarm",
        k: requiredTrials,
        old: arms.old,
      },
    };
  }
  return judgeFix(arms, input.otherCasesAtNewCommit);
}
