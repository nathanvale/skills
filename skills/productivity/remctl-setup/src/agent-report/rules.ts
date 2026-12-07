import type { ProgramResult } from "agent-cli-kernel";
import type { ProgramDetails } from "agent-cli-kernel/addons/programs";

export type AgentReportCheck = {
  readonly name: string;
  readonly status: string;
  readonly detail: string;
  readonly fix: string | null;
};

type ParsedAgentReport = {
  readonly ready: boolean;
  readonly fullReady: boolean;
  readonly hostTeamId: string | null;
  readonly checks: readonly AgentReportCheck[];
};

type ParseAgentReportResult =
  | { readonly ok: true; readonly report: ParsedAgentReport }
  | { readonly ok: false; readonly cause: "report-unparseable" };

export type AgentReportOutcome =
  | { readonly kind: "parsed"; readonly report: ParsedAgentReport }
  | {
      readonly kind: "failed";
      readonly cause: string;
      readonly repair: string;
    };

function asObject(value: unknown): object | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : null;
}

function readOwn(target: object, key: string): unknown {
  return Object.hasOwn(target, key) ? Reflect.get(target, key) : undefined;
}

function readNonEmptyString(target: object, key: string): string | null {
  const value = readOwn(target, key);
  return typeof value === "string" && value.length > 0 ? value : null;
}

function extractHostTeamId(capabilityHost: object): string | null {
  const app = asObject(readOwn(capabilityHost, "app"));
  if (app !== null) {
    const appSignature = asObject(readOwn(app, "signature"));
    if (appSignature !== null) {
      const teamId = readNonEmptyString(appSignature, "teamID");
      if (teamId !== null) return teamId;
    }
  }
  const directSignature = asObject(readOwn(capabilityHost, "signature"));
  if (directSignature !== null) {
    return readNonEmptyString(directSignature, "teamID");
  }
  return null;
}

function parseCheckRow(item: unknown): AgentReportCheck | null {
  const record = asObject(item);
  if (record === null) return null;
  const name = readNonEmptyString(record, "name");
  const status = readNonEmptyString(record, "status");
  const detail = readOwn(record, "detail");
  const rawFix = readOwn(record, "fix");
  if (name === null || status === null || typeof detail !== "string") {
    return null;
  }
  if (rawFix !== null && rawFix !== undefined && typeof rawFix !== "string") {
    return null;
  }
  return {
    name,
    status,
    detail,
    fix: rawFix ?? null,
  };
}

export function parseAgentReport(stdout: string): ParseAgentReportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(stdout);
  } catch {
    return { ok: false, cause: "report-unparseable" };
  }
  const root = asObject(raw);
  if (root === null) return { ok: false, cause: "report-unparseable" };

  const access = asObject(readOwn(root, "access"));
  const effective =
    access !== null ? asObject(readOwn(access, "effective")) : null;
  const ready = effective !== null ? readOwn(effective, "ready") : undefined;

  const capabilityHost = asObject(readOwn(root, "capabilityHost"));
  const fullReady =
    capabilityHost !== null ? readOwn(capabilityHost, "fullReady") : undefined;

  const rawChecks = readOwn(root, "checks");
  if (
    typeof ready !== "boolean" ||
    typeof fullReady !== "boolean" ||
    capabilityHost === null ||
    !Array.isArray(rawChecks)
  ) {
    return { ok: false, cause: "report-unparseable" };
  }

  const checks: AgentReportCheck[] = [];
  for (const item of rawChecks) {
    const parsed = parseCheckRow(item);
    if (parsed === null) return { ok: false, cause: "report-unparseable" };
    checks.push(parsed);
  }

  return {
    ok: true,
    report: {
      ready,
      fullReady,
      hostTeamId: extractHostTeamId(capabilityHost),
      checks,
    },
  };
}

export function classifyAgentReportRun(
  result: ProgramResult,
  details: ProgramDetails | undefined,
): AgentReportOutcome {
  if (details === undefined) {
    return {
      kind: "failed",
      cause: "check-crashed",
      repair:
        "Rerun doctor, and report the crash with its check name if it repeats.",
    };
  }
  if (details.timedOut) {
    return {
      kind: "failed",
      cause: "doctor-timeout",
      repair: "Rerun doctor; a first run may have just started the idle host.",
    };
  }
  if (details.signal !== null) {
    return {
      kind: "failed",
      cause: "doctor-signal",
      repair: "Rerun doctor.",
    };
  }
  if (!result.terminationConfirmed) {
    return {
      kind: "failed",
      cause: "doctor-unconfirmed",
      repair: "Rerun doctor.",
    };
  }
  if (details.stdoutTruncated) {
    return {
      kind: "failed",
      cause: "report-truncated",
      repair: "Run `remctl doctor --for-agent --json` by hand.",
    };
  }
  if (result.exitCode === 0 || result.exitCode === 1) {
    const parsed = parseAgentReport(result.stdout);
    if (!parsed.ok) {
      return {
        kind: "failed",
        cause: parsed.cause,
        repair:
          "Compare the installed version with the version this skill's fixtures record, then run `remctl doctor --for-agent` by hand.",
      };
    }
    return { kind: "parsed", report: parsed.report };
  }
  return {
    kind: "failed",
    cause: `doctor-exit-${String(result.exitCode)}`,
    repair: "Run `remctl doctor --for-agent` by hand and follow its report.",
  };
}
