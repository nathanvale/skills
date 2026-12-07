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

const SHEBANG_PROBE_BYTES = 256;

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
      agentReport: null,
    });
    return { worst: worstStatus(checks), checks };
  }

  const identity = await checkIdentity(options, installed.path);
  if (identity.kind !== "ok") {
    const checks = assembleFindings({
      installed,
      identity,
      agentReport: null,
    });
    return { worst: worstStatus(checks), checks };
  }

  let agentReport: DoctorFacts["agentReport"];
  try {
    agentReport = await readAgentReport({
      programs: options.programs,
      envProgram: options.envProgram,
      env: options.env,
      executablePath: installed.path,
      timeoutMilliseconds: options.deadlines.doctor,
      shutdownMilliseconds: options.deadlines.shutdown,
    });
  } catch {
    agentReport = { kind: "crashed" };
  }

  const checks = assembleFindings({
    installed,
    identity,
    agentReport,
  });
  return { worst: worstStatus(checks), checks };
}
