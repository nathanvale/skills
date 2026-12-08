import type { CauseTable } from "agent-cli-kernel";
import { commonCauses } from "agent-cli-kernel";

const domainRefusalRow = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "next",
} as const;

export const atuinHistoryCauses = {
  ...commonCauses,
  DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED: domainRefusalRow,
  DOMAIN_ATUIN_HISTORY_SESSION_REQUIRED: domainRefusalRow,
  DOMAIN_ATUIN_HISTORY_ATUIN_NOT_FOUND: domainRefusalRow,
  DOMAIN_ATUIN_HISTORY_ENV_NOT_FOUND: domainRefusalRow,
  DOMAIN_ATUIN_HISTORY_TIMEOUT: domainRefusalRow,
  DOMAIN_ATUIN_HISTORY_SIGNAL: domainRefusalRow,
  DOMAIN_ATUIN_HISTORY_UNCONFIRMED: domainRefusalRow,
  DOMAIN_ATUIN_HISTORY_OUTPUT_TRUNCATED: domainRefusalRow,
  DOMAIN_ATUIN_HISTORY_SEARCH_FAILED: domainRefusalRow,
  DOMAIN_ATUIN_HISTORY_MALFORMED_OUTPUT: domainRefusalRow,
} as const satisfies CauseTable;

export const SUCCESS_UNCHANGED =
  "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;

export const readOnlyEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

export const requiredStationFields = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;
