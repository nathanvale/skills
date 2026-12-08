import type { AgentReportOutcome } from "../agent-report/rules.ts";
import { CRASH_REPAIR } from "../causes.ts";
import type { DoctorFinding } from "./finding.ts";

const RELEASE_SIGNER_TEAM_ID = "4W35M4UN6R";

const LATEST_UNKNOWN_REPAIR = "Rerun doctor when online.";

const UPGRADE_DOWNLOAD_REPAIR =
  "Download RemCTL-arm64.dmg from the latest release and open 'Install RemCTL'.";

const UPGRADE_SOURCE_REPAIR =
  "Run `git pull`, then `./install.sh --from-source`.";

const UPGRADE_BOTH_REPAIR =
  "Download RemCTL-arm64.dmg from the latest release and open 'Install RemCTL', or run `git pull` then `./install.sh --from-source`.";

type SemverTuple = readonly [number, number, number];

type UpgradeRoute = "download" | "source" | "both";

export type LatestReleaseFact =
  | { readonly kind: "ok"; readonly version: string }
  | { readonly kind: "unknown" }
  | { readonly kind: "crashed" };

export function parseSemver(raw: string): SemverTuple | null {
  if (!/^\d+\.\d+\.\d+$/.test(raw)) return null;
  const parts = raw.split(".");
  const major = Number(parts[0]);
  const minor = Number(parts[1]);
  const patch = Number(parts[2]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  return [major, minor, patch];
}

export function compareSemver(
  installed: SemverTuple,
  latest: SemverTuple,
): -1 | 0 | 1 {
  if (installed[0] !== latest[0]) return installed[0] < latest[0] ? -1 : 1;
  if (installed[1] !== latest[1]) return installed[1] < latest[1] ? -1 : 1;
  if (installed[2] !== latest[2]) return installed[2] < latest[2] ? -1 : 1;
  return 0;
}

export function parseLatestReleaseVersion(bodyText: string): string | null {
  let raw: unknown;
  try {
    raw = JSON.parse(bodyText);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  if (!Object.hasOwn(raw, "tag_name")) return null;
  const rawTag: unknown = Reflect.get(raw, "tag_name");
  if (typeof rawTag !== "string") return null;
  const stripped = rawTag.startsWith("v") ? rawTag.slice(1) : rawTag;
  return parseSemver(stripped) !== null ? stripped : null;
}

export function classifyUpgradeRoute(hostTeamId: string | null): UpgradeRoute {
  if (hostTeamId === null || hostTeamId.length === 0) return "both";
  if (hostTeamId === RELEASE_SIGNER_TEAM_ID) return "download";
  return "source";
}

function upgradeRepairForRoute(route: UpgradeRoute): string {
  switch (route) {
    case "download":
      return UPGRADE_DOWNLOAD_REPAIR;
    case "source":
      return UPGRADE_SOURCE_REPAIR;
    case "both":
      return UPGRADE_BOTH_REPAIR;
    default: {
      const unhandled: never = route;
      return unhandled;
    }
  }
}

export function assembleVersionFinding(
  installedVersion: string,
  latestRelease: LatestReleaseFact | null,
  agentReport: AgentReportOutcome | { readonly kind: "crashed" } | null,
): DoctorFinding {
  if (latestRelease === null || latestRelease.kind === "crashed") {
    return {
      check: "version",
      status: "fail",
      cause: "check-crashed",
      repair: CRASH_REPAIR,
    };
  }
  switch (latestRelease.kind) {
    case "unknown":
      return {
        check: "version",
        status: "warn",
        cause: "latest-unknown",
        repair: LATEST_UNKNOWN_REPAIR,
      };
    case "ok": {
      const installedSemver = parseSemver(installedVersion);
      const latestSemver = parseSemver(latestRelease.version);
      if (installedSemver === null || latestSemver === null) {
        return {
          check: "version",
          status: "warn",
          cause: "latest-unknown",
          repair: LATEST_UNKNOWN_REPAIR,
        };
      }
      if (compareSemver(installedSemver, latestSemver) >= 0) {
        return { check: "version", status: "ok", cause: null, repair: null };
      }
      const hostTeamId =
        agentReport !== null && agentReport.kind === "parsed"
          ? agentReport.report.hostTeamId
          : null;
      return {
        check: "version",
        status: "warn",
        cause: "behind-latest",
        repair: upgradeRepairForRoute(classifyUpgradeRoute(hostTeamId)),
      };
    }
    default: {
      const unhandled: never = latestRelease;
      return unhandled;
    }
  }
}
