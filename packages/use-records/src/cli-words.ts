import type { CauseTable } from "agent-cli-kernel";
import { commonCauses } from "agent-cli-kernel";
import { join } from "node:path";

const refusedRow = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "next",
} as const;

const handoffRow = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "handoff",
} as const;

const failedAfterWriteRow = {
  outcome: "failed",
  transactionState: "completed",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "handoff",
} as const;

const unconfirmedRow = {
  outcome: "failed",
  transactionState: "unknown",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "handoff",
} as const;

export const causes = {
  ...commonCauses,
  SUCCESS_RECORDING_OFF: {
    outcome: "success",
    transactionState: "unchanged",
    failureClass: null,
    exitCode: 0,
    retryable: false,
    guidance: "next",
  },
  DOMAIN_SWITCH_UNTIL_INVALID: refusedRow,
  DOMAIN_SWITCH_HELD: handoffRow,
  DOMAIN_SWITCH_UNRESOLVED: handoffRow,
  DOMAIN_SWITCH_STATE_UNAVAILABLE: handoffRow,
  DOMAIN_SWITCH_UNCONFIRMED: unconfirmedRow,
  DOMAIN_REPORT_BASE_INVALID: refusedRow,
  DOMAIN_REPORT_GAP_MISSING: refusedRow,
  DOMAIN_REPORT_GAP_UNEXPECTED: refusedRow,
  DOMAIN_REPORT_INPUT_INVALID: refusedRow,
  DOMAIN_REPORT_INTRODUCED_BY_INVALID: refusedRow,
  DOMAIN_REPORT_NOTE_TOO_LONG: refusedRow,
  DOMAIN_REPORT_PRIORITY_MINOR: refusedRow,
  DOMAIN_REPORT_STAMPED_FIELD: refusedRow,
  DOMAIN_REPORT_STATE_ROOT_INVALID: refusedRow,
  DOMAIN_REPORT_WRITE_FAILED: failedAfterWriteRow,
  DOMAIN_REPORT_HELD: handoffRow,
  DOMAIN_REPORT_UNRESOLVED: handoffRow,
  DOMAIN_REPORT_STATE_UNAVAILABLE: handoffRow,
  DOMAIN_REPORT_UNCONFIRMED: unconfirmedRow,
  DOMAIN_RETRO_STATE_ROOT_INVALID: refusedRow,
  DOMAIN_RETRO_SIGNATURE_UNKNOWN: refusedRow,
  DOMAIN_RETRO_PACK_MISSING: refusedRow,
  DOMAIN_RETRO_CASE_EXISTS: refusedRow,
  DOMAIN_RETRO_WRITE_FAILED: failedAfterWriteRow,
  DOMAIN_RETRO_DRAFT_UNCONFIRMED: unconfirmedRow,
  DOMAIN_RETRO_DRAFT_HELD: handoffRow,
  DOMAIN_RETRO_DRAFT_UNRESOLVED: handoffRow,
  DOMAIN_RETRO_STATE_UNAVAILABLE: handoffRow,
  DOMAIN_TRIAL_DATE_INVALID: refusedRow,
  DOMAIN_TRIAL_REPO_MISSING: refusedRow,
  DOMAIN_TRIAL_REPO_NOT_GIT: refusedRow,
  DOMAIN_TRIAL_GIT_FAILED: refusedRow,
  DOMAIN_TRIAL_COMMIT_MISSING: refusedRow,
  DOMAIN_TRIAL_RESULTS_REFUSED: refusedRow,
  DOMAIN_TRIAL_MIXED_PINS: refusedRow,
  DOMAIN_TRIAL_MIXED_COMMITS: refusedRow,
  DOMAIN_TRIAL_EXCESS_TRIALS: refusedRow,
  DOMAIN_RUNTIME_UNSUPPORTED: refusedRow,
} as const satisfies CauseTable;

export const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

export const stationWords = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;

export const succeeded =
  "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
export const completed =
  "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses;
const supportedBunMajor = "1";

export const runtimeRepair = `Run this CLI with Bun ${supportedBunMajor}.x, the version the skills repository pins in package.json devEngines.`;

export function runtimeSupported(version: string): boolean {
  return version.split(".")[0] === supportedBunMajor;
}

export const runtimeStationWords = {
  ...stationWords,
  causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
  trigger: "The CLI runs on a Bun major version other than the pinned one.",
  guidance: { next: { kind: "instruction", text: runtimeRepair } },
  repairAction: `Repair: ${runtimeRepair}`,
  independentObservable: "The Bun version's major part differs from 1.",
} as const;

export function recordsFolder(stateRoot: string, skill: string): string {
  return join(stateRoot, skill, "records");
}
