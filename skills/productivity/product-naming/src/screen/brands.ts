const millisecondsBrand: unique symbol = Symbol("milliseconds");
const epochMillisecondsBrand: unique symbol = Symbol("epochMilliseconds");
const candidateNameBrand: unique symbol = Symbol("candidateName");

export const MAX_TIMEOUT_MS = 2_147_483_647;

export type Milliseconds = {
  readonly [millisecondsBrand]: true;
  readonly value: number;
};

export type EpochMilliseconds = {
  readonly [epochMillisecondsBrand]: true;
  readonly value: number;
};

export type CandidateName = {
  readonly [candidateNameBrand]: true;
  readonly value: string;
};

export type RdapTld = "dev" | "app" | "sh" | "io" | "com";

export const DEFAULT_RDAP_TLDS: readonly RdapTld[] = [
  "dev",
  "app",
  "sh",
  "io",
  "com",
];

const CANDIDATE_NAME_PATTERN = /^[a-z][a-z0-9]{1,31}$/;

export function makeMilliseconds(raw: number): Milliseconds {
  if (!Number.isFinite(raw) || raw <= 0) {
    return { [millisecondsBrand]: true, value: 0 };
  }
  const clamped = Math.min(Math.ceil(raw), MAX_TIMEOUT_MS);
  return { [millisecondsBrand]: true, value: clamped };
}

export function makeEpochMilliseconds(raw: number): EpochMilliseconds {
  if (!Number.isFinite(raw)) {
    throw new Error(`Invalid epoch milliseconds: ${String(raw)}.`);
  }
  return { [epochMillisecondsBrand]: true, value: Math.trunc(raw) };
}

export function parseCandidateName(raw: string): CandidateName | null {
  const trimmed = raw.trim().toLowerCase();
  if (!CANDIDATE_NAME_PATTERN.test(trimmed)) return null;
  return { [candidateNameBrand]: true, value: trimmed };
}

export function isCandidateNameFormat(raw: string): boolean {
  return CANDIDATE_NAME_PATTERN.test(raw);
}
