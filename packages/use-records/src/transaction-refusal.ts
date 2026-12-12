import type { Refusal } from "agent-cli-kernel/addons/state";

type Refused<Cause extends string> = {
  readonly causeCode: Cause;
  readonly repair: string;
};

type TransactionRefusals<
  Held extends string,
  Unresolved extends string,
  Unavailable extends string,
> = {
  readonly held: Refused<Held>;
  readonly unresolved: Refused<Unresolved>;
  readonly unavailable: Refused<Unavailable>;
};

export function transactionRefusal<
  const Held extends string,
  const Unresolved extends string,
  const Unavailable extends string,
>(
  kind: Refusal["kind"],
  refusals: TransactionRefusals<Held, Unresolved, Unavailable>,
): Refused<Held> | Refused<Unresolved> | Refused<Unavailable> {
  if (kind === "held-lock") return refusals.held;
  if (kind === "unresolved-case") return refusals.unresolved;
  return refusals.unavailable;
}
