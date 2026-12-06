import { spawn } from "node:child_process";
import type { Readable } from "node:stream";
import type { LoadedEvalCheck } from "../../src/eval-case.ts";
import { errorCode } from "../../src/record-log.ts";

type EvalCheckRunResult =
  | {
      readonly kind: "passed";
      readonly name: string;
      readonly exitCode: 0;
      readonly stdout: string;
      readonly stderr: string;
      readonly stdoutTruncated: boolean;
      readonly stderrTruncated: boolean;
    }
  | {
      readonly kind: "failed";
      readonly name: string;
      readonly exitCode: number;
      readonly stdout: string;
      readonly stderr: string;
      readonly stdoutTruncated: boolean;
      readonly stderrTruncated: boolean;
    }
  | {
      readonly kind: "signaled";
      readonly name: string;
      readonly signal: NodeJS.Signals;
      readonly timedOut: boolean;
      readonly stdout: string;
      readonly stderr: string;
      readonly stdoutTruncated: boolean;
      readonly stderrTruncated: boolean;
    }
  | {
      readonly kind: "spawn-error";
      readonly name: string;
      readonly code: string;
    };

type RunEvalCheckOptions = {
  readonly check: LoadedEvalCheck;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly maxOutputBytes?: number;
  readonly graceMs?: number;
};

type RunEvalChecksOptions = {
  readonly checks: readonly [LoadedEvalCheck, ...LoadedEvalCheck[]];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly maxOutputBytes?: number;
  readonly graceMs?: number;
};

type CappedCapture = {
  readonly text: string;
  readonly truncated: boolean;
};

const defaultMaxOutputBytes = 65_536;
const defaultGraceMs = 1_000;

function resolveCommand(command: readonly [string, ...string[]]): {
  readonly executable: string;
  readonly args: readonly string[];
} {
  const [executable, ...rest] = command;
  if (executable === "bun" || executable.endsWith("/bun")) {
    const args = rest.includes("--no-env-file")
      ? rest
      : ["--no-env-file", ...rest];
    return { executable: process.execPath, args };
  }
  return { executable, args: rest };
}

function cleanEnv(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function killProcessGroup(
  pid: number | undefined,
  signal: NodeJS.Signals,
): void {
  if (pid === undefined || pid <= 0) return;
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (errorCode(error) !== "ESRCH") throw error;
  }
}

function captureStream(
  stream: Readable,
  maxBytes: number,
): Promise<CappedCapture> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let collected = 0;
    let truncated = false;
    stream.on("data", (chunk: Buffer | string) => {
      const bytes =
        typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      if (collected < maxBytes) {
        const remaining = maxBytes - collected;
        if (bytes.length <= remaining) {
          chunks.push(bytes);
          collected += bytes.length;
        } else {
          chunks.push(bytes.subarray(0, remaining));
          collected = maxBytes;
          truncated = true;
        }
      } else {
        truncated = true;
      }
    });
    const finish = () => {
      resolve({
        text: Buffer.concat(chunks).toString("utf8"),
        truncated,
      });
    };
    stream.once("end", finish);
    stream.once("close", finish);
    stream.once("error", finish);
  });
}

function classifyExit(options: {
  readonly name: string;
  readonly signal: NodeJS.Signals | null;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly stdout: CappedCapture;
  readonly stderr: CappedCapture;
}): EvalCheckRunResult {
  if (options.signal !== null) {
    return {
      kind: "signaled",
      name: options.name,
      signal: options.signal,
      timedOut: options.timedOut,
      stdout: options.stdout.text,
      stderr: options.stderr.text,
      stdoutTruncated: options.stdout.truncated,
      stderrTruncated: options.stderr.truncated,
    };
  }
  const code = options.exitCode ?? 1;
  if (code === 0) {
    return {
      kind: "passed",
      name: options.name,
      exitCode: 0,
      stdout: options.stdout.text,
      stderr: options.stderr.text,
      stdoutTruncated: options.stdout.truncated,
      stderrTruncated: options.stderr.truncated,
    };
  }
  return {
    kind: "failed",
    name: options.name,
    exitCode: code,
    stdout: options.stdout.text,
    stderr: options.stderr.text,
    stdoutTruncated: options.stdout.truncated,
    stderrTruncated: options.stderr.truncated,
  };
}

export async function runEvalCheck(
  options: RunEvalCheckOptions,
): Promise<EvalCheckRunResult> {
  const { executable, args } = resolveCommand(options.check.command);
  const maxBytes = options.maxOutputBytes ?? defaultMaxOutputBytes;
  const graceMs = options.graceMs ?? defaultGraceMs;
  const child = spawn(executable, [...args], {
    cwd: options.cwd,
    env: cleanEnv(options.env),
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });

  const stdoutPromise = captureStream(child.stdout, maxBytes);
  const stderrPromise = captureStream(child.stderr, maxBytes);

  let timedOut = false;
  let settled = false;
  let escalationTimer: ReturnType<typeof setTimeout> | undefined;

  const timeoutTimer = setTimeout(() => {
    if (settled) return;
    timedOut = true;
    killProcessGroup(child.pid, "SIGTERM");
    escalationTimer = setTimeout(() => {
      if (!settled) killProcessGroup(child.pid, "SIGKILL");
    }, graceMs);
  }, options.check.timeoutMs.value);

  try {
    const outcome = await new Promise<
      | { readonly kind: "error"; readonly code: string }
      | {
          readonly kind: "exit";
          readonly exitCode: number | null;
          readonly signal: NodeJS.Signals | null;
        }
    >((resolve) => {
      child.once("error", (error) => {
        settled = true;
        resolve({ kind: "error", code: errorCode(error) });
      });
      child.once("close", (code, signal) => {
        settled = true;
        resolve({
          kind: "exit",
          exitCode: code,
          signal: child.signalCode ?? signal,
        });
      });
    });

    if (outcome.kind === "error") {
      return {
        kind: "spawn-error",
        name: options.check.name,
        code: outcome.code,
      };
    }
    const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise]);
    return classifyExit({
      name: options.check.name,
      signal: outcome.signal,
      exitCode: outcome.exitCode,
      timedOut,
      stdout,
      stderr,
    });
  } finally {
    clearTimeout(timeoutTimer);
    clearTimeout(escalationTimer);
    killProcessGroup(child.pid, "SIGTERM");
    killProcessGroup(child.pid, "SIGKILL");
  }
}

export async function runEvalChecks(
  options: RunEvalChecksOptions,
): Promise<readonly EvalCheckRunResult[]> {
  const results: EvalCheckRunResult[] = [];
  for (const check of options.checks) {
    results.push(
      await runEvalCheck({
        check,
        cwd: options.cwd,
        env: options.env,
        ...(options.maxOutputBytes === undefined
          ? {}
          : { maxOutputBytes: options.maxOutputBytes }),
        ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
      }),
    );
  }
  return results;
}
