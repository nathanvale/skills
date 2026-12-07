export type DoctorStatus = "ok" | "warn" | "fail" | "skipped";

export type DoctorFinding = {
  readonly check: string;
  readonly status: DoctorStatus;
  readonly cause: string | null;
  readonly repair: string | null;
};

const statusRank: Readonly<Record<DoctorStatus, number>> = {
  skipped: 0,
  ok: 1,
  warn: 2,
  fail: 3,
};

export function worstStatus(checks: readonly DoctorFinding[]): DoctorStatus {
  let worst: DoctorStatus = "skipped";
  for (const item of checks) {
    if (statusRank[item.status] > statusRank[worst]) {
      worst = item.status;
    }
  }
  return worst;
}
