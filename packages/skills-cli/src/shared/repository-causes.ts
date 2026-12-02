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

export const repositoryCauses = {
  ...commonCauses,
  DOMAIN_BUNDLES_STALE: domainRefusal,
  DOMAIN_BUNDLE_BUILD_FAILED: domainRefusal,
  DOMAIN_CHANGESET_MISSING: domainRefusal,
  DOMAIN_CHANGESETS_GIT_FAILED: domainRefusal,
  DOMAIN_PROGRAM_MISSING: domainRefusal,
  DOMAIN_PRUNE_HELD: handoffRefusal,
  DOMAIN_PRUNE_UNRESOLVED: handoffRefusal,
  DOMAIN_PRUNE_UNAVAILABLE: handoffRefusal,
  DOMAIN_PRUNE_FAILED: {
    ...handoffRefusal,
    outcome: "failed",
    transactionState: "completed",
  },
  DOMAIN_PRUNE_UNCONFIRMED: {
    ...handoffRefusal,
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
