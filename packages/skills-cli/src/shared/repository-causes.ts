import type { CauseTable } from "agent-cli-kernel";
import { commonCauses } from "agent-cli-kernel";

const domainRefusal = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "next",
} as const;

const handoffRefusal = { ...domainRefusal, guidance: "handoff" } as const;

const completedFailure = {
  ...handoffRefusal,
  outcome: "failed",
  transactionState: "completed",
} as const;

export const repositoryCauses = {
  ...commonCauses,
  DOMAIN_BUNDLES_STALE: domainRefusal,
  DOMAIN_BUNDLE_BUILD_FAILED: domainRefusal,
  DOMAIN_CHANGESET_MISSING: domainRefusal,
  DOMAIN_CHANGESETS_GIT_FAILED: domainRefusal,
  DOMAIN_PROGRAM_MISSING: domainRefusal,
  DOMAIN_TASKS_FAILED: { ...domainRefusal, carriesData: true },
  DOMAIN_SETUP_DOCTOR_STEP_FAILED: domainRefusal,
  DOMAIN_SETUP_TASKS_STEP_FAILED: domainRefusal,
  DOMAIN_PRUNE_PACKAGE_UNKNOWN: domainRefusal,
  DOMAIN_PRUNE_OUT_DIR_NOT_EMPTY: domainRefusal,
  DOMAIN_PRUNE_HELD: handoffRefusal,
  DOMAIN_PRUNE_UNRESOLVED: handoffRefusal,
  DOMAIN_PRUNE_UNAVAILABLE: handoffRefusal,
  DOMAIN_PRUNE_FAILED: completedFailure,
  DOMAIN_PRUNE_UNCONFIRMED: {
    ...handoffRefusal,
    outcome: "failed",
    transactionState: "unknown",
  },
  SUCCESS_STOP_GATE_STEPPED_ASIDE: {
    ...commonCauses.SUCCESS_COMPLETED,
  },
  DOMAIN_STOP_GATE_BLOCKED: completedFailure,
  DOMAIN_STOP_GATE_HELD: handoffRefusal,
  DOMAIN_STOP_GATE_UNRESOLVED: handoffRefusal,
  DOMAIN_STOP_GATE_UNAVAILABLE: handoffRefusal,
  DOMAIN_STOP_GATE_UNCONFIRMED: {
    ...handoffRefusal,
    outcome: "failed",
    transactionState: "unknown",
  },
  DOMAIN_AGENTS_BLOCK_STALE: domainRefusal,
  DOMAIN_AGENTS_BLOCK_BROKEN: domainRefusal,
  DOMAIN_AGENTS_HELD: handoffRefusal,
  DOMAIN_AGENTS_UNRESOLVED: handoffRefusal,
  DOMAIN_AGENTS_UNAVAILABLE: handoffRefusal,
  DOMAIN_AGENTS_UNCONFIRMED: {
    ...handoffRefusal,
    outcome: "failed",
    transactionState: "unknown",
  },
  DOMAIN_BLOCKS_DRIFT: domainRefusal,
  DOMAIN_BLOCKS_BROKEN: domainRefusal,
  DOMAIN_BLOCKS_SOURCES_INVALID: domainRefusal,
  DOMAIN_BLOCKS_HELD: handoffRefusal,
  DOMAIN_BLOCKS_UNRESOLVED: handoffRefusal,
  DOMAIN_BLOCKS_UNAVAILABLE: handoffRefusal,
  DOMAIN_BLOCKS_UNCONFIRMED: {
    ...handoffRefusal,
    outcome: "failed",
    transactionState: "unknown",
  },
  DOMAIN_RECORDED_SIZE_GREW: { ...domainRefusal, carriesData: true },
  DOMAIN_RECORDED_SIZE_GIT_FAILED: domainRefusal,
  DOMAIN_RECORDED_SIZE_FILE_INVALID: domainRefusal,
  DOMAIN_RECORDED_SIZE_SETTINGS_INVALID: domainRefusal,
  DOMAIN_RECORDED_SIZE_FALLOW_FAILED: domainRefusal,
  DOMAIN_FLAKY_TESTS_NEW: { ...domainRefusal, carriesData: true },
  DOMAIN_FLAKY_TESTS_REASON_MISSING: { ...domainRefusal, carriesData: true },
  DOMAIN_FLAKY_TESTS_SCOPE_MISSING: domainRefusal,
  DOMAIN_FLAKY_TESTS_RUN_FAILED: domainRefusal,
  DOMAIN_FLAKY_TESTS_PACKAGE_UNKNOWN: domainRefusal,
  DOMAIN_FLAKY_TESTS_FILE_UNREADABLE: domainRefusal,
  DOMAIN_FLAKY_TESTS_HELD: { ...domainRefusal, guidance: "handoff" },
  DOMAIN_FLAKY_TESTS_UNRESOLVED: { ...domainRefusal, guidance: "handoff" },
  DOMAIN_FLAKY_TESTS_UNAVAILABLE: { ...domainRefusal, guidance: "handoff" },
  DOMAIN_FLAKY_TESTS_UNCONFIRMED: {
    ...domainRefusal,
    guidance: "handoff",
    outcome: "failed",
    transactionState: "unknown",
  },
} as const satisfies CauseTable;

export const readOnlyStation = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;

export const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

export const rootOption = {
  name: "--root",
  aliases: [],
  summary:
    "Repository root to check (defaults to the repository that holds this CLI).",
  required: false,
  repeatable: false,
  value: {
    kind: "string",
    minLength: 1,
    maxLength: 4096,
    choices: null,
    pattern: null,
  },
} as const;
