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

export const repositoryCauses = {
  ...commonCauses,
  DOMAIN_BUNDLES_STALE: domainRefusal,
  DOMAIN_BUNDLE_BUILD_FAILED: domainRefusal,
  DOMAIN_CHANGESET_MISSING: domainRefusal,
  DOMAIN_CHANGESETS_GIT_FAILED: domainRefusal,
  DOMAIN_PROGRAM_MISSING: domainRefusal,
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
