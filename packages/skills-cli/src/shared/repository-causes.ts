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
  DOMAIN_RECORDED_SIZE_GREW: { ...domainRefusal, carriesData: true },
  DOMAIN_RECORDED_SIZE_GIT_FAILED: domainRefusal,
  DOMAIN_RECORDED_SIZE_FILE_INVALID: domainRefusal,
  DOMAIN_RECORDED_SIZE_SETTINGS_INVALID: domainRefusal,
  DOMAIN_RECORDED_SIZE_FALLOW_FAILED: domainRefusal,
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
