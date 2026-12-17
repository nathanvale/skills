import type { CauseTable } from "agent-cli-kernel";
import { commonCauses } from "agent-cli-kernel";

const refusalCause = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "next",
} as const;

export const productNamingCauses = {
  ...commonCauses,
  DOMAIN_PRODUCT_NAMING_NO_CANDIDATES: refusalCause,
  DOMAIN_PRODUCT_NAMING_INPUT_UNREADABLE: refusalCause,
  DOMAIN_PRODUCT_NAMING_INPUT_INVALID: refusalCause,
  DOMAIN_PRODUCT_NAMING_GITHUB_UNAUTHENTICATED: refusalCause,
} as const satisfies CauseTable;
