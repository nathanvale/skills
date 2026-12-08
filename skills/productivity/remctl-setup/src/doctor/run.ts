import { closeSync, openSync, readSync } from "node:fs";
import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import { readAgentReport } from "../agent-report/read.ts";
import { OUTPUT_LIMIT_BYTES } from "../causes.ts";
import type { DoctorFinding, DoctorStatus } from "./finding.ts";
import { worstStatus } from "./finding.ts";
import type { DoctorFacts, IdentityFact } from "./rules.ts";
import {
  assembleFindings,
  buildEnvWrapperArgs,
  isPythonClientShebang,
  parseRemctlVersion,
  resolveRemctlExecutable,
} from "./rules.ts";
import type { LatestReleaseFact } from "./version.ts";
import { parseLatestReleaseVersion } from "./version.ts";

const SHEBANG_PROBE_BYTES = 256;

const LATEST_RELEASE_MAX_BYTES = 262_144;

export type DoctorDeadlines = {
  readonly version: number;
  readonly doctor: number;
  readonly lookup: number;
  readonly shutdown: number;
};

type RunDoctorOptions = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly latestReleaseUrl: string;
  readonly deadlines: DoctorDeadlines;
  readonly programs: Pick<ProgramsCapability, "inspect">;
  readonly envProgram: ParsedPath;
  readonly signal: AbortSignal;
};

type RunDoctorResult = {
  readonly worst: DoctorStatus;
  readonly checks: readonly DoctorFinding[];
};

function closeQuietly(fd: number): void {
  try {
    closeSync(fd);
  } catch {
    return;
  }
}

function readFirstLine(filePath: string): string {
  let fd: number | null = null;
  try {
    fd = openSync(filePath, "r");
    const buffer = Buffer.alloc(SHEBANG_PROBE_BYTES);
    const bytesRead = readSync(fd, buffer, 0, SHEBANG_PROBE_BYTES, 0);
    const text = buffer.subarray(0, bytesRead).toString("utf8");
    const newlineIndex = text.indexOf("\n");
    return newlineIndex === -1 ? text : text.slice(0, newlineIndex);
  } catch {
    return "";
  } finally {
    if (fd !== null) {
      closeQuietly(fd);
    }
  }
}

async function checkIdentity(
  options: RunDoctorOptions,
  executablePath: string,
): Promise<IdentityFact> {
  try {
    const result = await options.programs.inspect({
      executable: options.envProgram,
      args: buildEnvWrapperArgs(options.env, executablePath, ["--version"]),
      timeoutMilliseconds: options.deadlines.version,
      outputLimitBytes: OUTPUT_LIMIT_BYTES,
      shutdownMilliseconds: options.deadlines.shutdown,
    });
    const details = programDetails(result);
    if (details === undefined) {
      return { kind: "crashed" };
    }
    if (
      !details.timedOut &&
      details.signal === null &&
      !details.stdoutTruncated &&
      result.terminationConfirmed &&
      result.exitCode === 0
    ) {
      const version = parseRemctlVersion(result.stdout);
      if (version !== null) {
        return { kind: "ok", version };
      }
    }
    const firstLine = readFirstLine(executablePath);
    if (isPythonClientShebang(firstLine)) {
      return { kind: "client-python-failed" };
    }
    return { kind: "not-remctl" };
  } catch {
    return { kind: "crashed" };
  }
}

async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
): Promise<string | null> {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const trimmed = contentLengthHeader.trim();
    if (/^\d+$/.test(trimmed) && Number(trimmed) > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
  }
  if (response.body === null) {
    return null;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let decoded = "";
  let totalBytes = 0;
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        return null;
      }
      decoded += decoder.decode(value, { stream: true });
    }
    decoded += decoder.decode();
    return decoded;
  } finally {
    if (!finished) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}

async function fetchLatestRelease(
  url: string,
  timeoutMilliseconds: number,
  parentSignal: AbortSignal,
): Promise<LatestReleaseFact> {
  try {
    const signal = AbortSignal.any([
      parentSignal,
      AbortSignal.timeout(timeoutMilliseconds),
    ]);
    const response = await fetch(url, {
      signal,
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "remctl-setup-doctor",
      },
    });
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      return { kind: "unknown" };
    }
    const bodyText = await readBoundedResponseText(
      response,
      LATEST_RELEASE_MAX_BYTES,
    );
    if (bodyText === null) {
      return { kind: "unknown" };
    }
    const version = parseLatestReleaseVersion(bodyText);
    if (version === null) {
      return { kind: "unknown" };
    }
    return { kind: "ok", version };
  } catch {
    return { kind: "unknown" };
  }
}

async function readAgentReportSafely(
  options: RunDoctorOptions,
  executablePath: string,
): Promise<DoctorFacts["agentReport"]> {
  try {
    return await readAgentReport({
      programs: options.programs,
      envProgram: options.envProgram,
      env: options.env,
      executablePath,
      timeoutMilliseconds: options.deadlines.doctor,
      shutdownMilliseconds: options.deadlines.shutdown,
    });
  } catch {
    return { kind: "crashed" };
  }
}

export async function runDoctor(
  options: RunDoctorOptions,
): Promise<RunDoctorResult> {
  let installed: DoctorFacts["installed"];
  try {
    const found = resolveRemctlExecutable(options.env);
    installed =
      found !== null ? { kind: "found", path: found } : { kind: "missing" };
  } catch {
    installed = { kind: "crashed" };
  }

  if (installed.kind !== "found") {
    const checks = assembleFindings({
      installed,
      identity: null,
      latestRelease: null,
      agentReport: null,
    });
    return { worst: worstStatus(checks), checks };
  }

  const identity = await checkIdentity(options, installed.path);
  if (identity.kind !== "ok") {
    const checks = assembleFindings({
      installed,
      identity,
      latestRelease: null,
      agentReport: null,
    });
    return { worst: worstStatus(checks), checks };
  }

  const [agentReport, latestRelease] = await Promise.all([
    readAgentReportSafely(options, installed.path),
    fetchLatestRelease(
      options.latestReleaseUrl,
      options.deadlines.lookup,
      options.signal,
    ),
  ]);

  const checks = assembleFindings({
    installed,
    identity,
    latestRelease,
    agentReport,
  });
  return { worst: worstStatus(checks), checks };
}
