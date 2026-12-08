export type DoctorCheckName =
  | "installed"
  | "pin"
  | "version"
  | "shell-hook"
  | "filters"
  | "database"
  | "agent-read";

export type DoctorStatus = "ok" | "warn" | "fail" | "skipped";

export type AtuinInstallRoute =
  | "installer"
  | "mise-managed"
  | "mise"
  | "homebrew"
  | "other";

type DoctorCause =
  | "installed-ok"
  | "atuin-not-found"
  | "version-check-failed"
  | "version-unparseable"
  | "version-too-old"
  | "installed-failed"
  | "pin-matched"
  | "pin-mismatch"
  | "pin-missing"
  | "pin-unreadable"
  | "pin-malformed"
  | "pin-failed"
  | "up-to-date"
  | "update-available"
  | "latest-unknown"
  | "shell-hook-ok"
  | "shell-unknown"
  | "shell-hook-missing"
  | "filters-ok"
  | "filter-disabled"
  | "filters-unparseable"
  | "database-fresh"
  | "database-stale"
  | "database-missing"
  | "info-unparseable"
  | "agent-read-ok"
  | "agent-read-no-env-file"
  | "agent-read-session-required"
  | "agent-read-atuin-not-found"
  | "agent-read-env-not-found"
  | "agent-read-timeout"
  | "agent-read-signal"
  | "agent-read-unconfirmed"
  | "agent-read-output-truncated"
  | "agent-read-failed"
  | "agent-read-malformed-output"
  | "check-crashed";

type DoctorFindingBase = {
  readonly check: DoctorCheckName;
  readonly cause: DoctorCause;
  readonly route?: AtuinInstallRoute;
};

export type DoctorFinding =
  | (DoctorFindingBase & {
      readonly status: "ok";
    })
  | (DoctorFindingBase & {
      readonly status: "skipped";
    })
  | (DoctorFindingBase & {
      readonly status: "warn";
      readonly repair: string;
    })
  | (DoctorFindingBase & {
      readonly status: "fail";
      readonly repair: string;
    });

function statusRank(status: DoctorStatus): number {
  switch (status) {
    case "skipped":
      return 0;
    case "ok":
      return 1;
    case "warn":
      return 2;
    case "fail":
      return 3;
    default: {
      const unhandled: never = status;
      return unhandled;
    }
  }
}

export function worstStatus(findings: readonly DoctorFinding[]): DoctorStatus {
  let worst: DoctorStatus = "skipped";
  for (const finding of findings) {
    if (statusRank(finding.status) > statusRank(worst)) {
      worst = finding.status;
    }
  }
  return worst;
}
