import type { CauseTable } from "agent-cli-kernel";
import { commonCauses } from "agent-cli-kernel";

export const remctlSetupCauses = {
  ...commonCauses,
  DOMAIN_REMCTL_SETUP_NO_ENV_FILE_REQUIRED: {
    outcome: "refused",
    transactionState: "unchanged",
    failureClass: "domain",
    exitCode: 3,
    retryable: false,
    guidance: "next",
    carriesData: true,
  },
} as const satisfies CauseTable;

export const SUCCESS_UNCHANGED =
  "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;

export const readOnlyStationDefaults = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;

export const readOnlyEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

export const OUTPUT_LIMIT_BYTES = 1_048_576;

export const CRASH_REPAIR =
  "Rerun doctor, and report the crash with its check name if it repeats.";
