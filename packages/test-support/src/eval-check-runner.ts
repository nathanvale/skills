import { spawn } from "node:child_process";
import type { CappedCapture, CapturedStreams } from "./eval-check-streams.ts";
import {
  captureStream,
  emptyStreams,
  errorCodeOf,
} from "./eval-check-streams.ts";
import { stopProcess } from "./test-run.ts";

export type EvalCheckSpec = {
  readonly name: string;
  readonly command: readonly [string, ...string[]];
  readonly timeoutMs?: number;
};

export type EvalCheckRunResult =
  | ({
      readonly kind: "passed";
      readonly name: string;
      readonly exitCode: 0;
      readonly terminationConfirmed: true;
    } & CapturedStreams)
  | ({
      readonly kind: "failed";
      readonly name: string;
      readonly exitCode: number;
      readonly terminationConfirmed: true;
    } & CapturedStreams)
  | ({
      readonly kind: "signaled";
      readonly name: string;
      readonly signal: NodeJS.Signals;
      readonly timedOut: boolean;
      readonly aborted: boolean;
      readonly terminationConfirmed: boolean;
    } & CapturedStreams)
  | ({
      readonly kind: "timed-out";
      readonly name: string;
      readonly terminationConfirmed: boolean;
    } & CapturedStreams)
  | ({
      readonly kind: "aborted";
      readonly name: string;
      readonly terminationConfirmed: boolean;
    } & CapturedStreams)
  | {
      readonly kind: "spawn-error";
      readonly name: string;
      readonly code: string;
    }
  | {
      readonly kind: "stream-error";
      readonly name: string;
      readonly stream: "stdout" | "stderr";
      readonly code: string;
      readonly terminationConfirmed: boolean;
    };

type RunEvalCheckOptions = {
  readonly check: EvalCheckSpec;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
  readonly graceMs?: number;
  readonly maxOutputBytes?: number;
  readonly signal?: AbortSignal;
  readonly onStdoutLine?: (line: string) => void;
};

type RunEvalChecksOptions = {
  readonly checks: readonly [EvalCheckSpec, ...EvalCheckSpec[]];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
  readonly graceMs?: number;
  readonly maxOutputBytes?: number;
  readonly signal?: AbortSignal;
};

const defaultTimeoutMs = 30_000;
const defaultGraceMs = 2_000;
const defaultMaxOutputBytes = 65_536;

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

function classifyExit(options: {
  readonly name: string;
  readonly signal: NodeJS.Signals | null;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly aborted: boolean;
  readonly terminationConfirmed: boolean;
  readonly stdout: CappedCapture;
  readonly stderr: CappedCapture;
}): EvalCheckRunResult {
  if (!options.stdout.ok) {
    return {
      kind: "stream-error",
      name: options.name,
      stream: "stdout",
      code: options.stdout.code,
      terminationConfirmed: options.terminationConfirmed,
    };
  }
  if (!options.stderr.ok) {
    return {
      kind: "stream-error",
      name: options.name,
      stream: "stderr",
      code: options.stderr.code,
      terminationConfirmed: options.terminationConfirmed,
    };
  }
  const streams: CapturedStreams = {
    stdout: options.stdout.text,
    stderr: options.stderr.text,
    stdoutTruncated: options.stdout.truncated,
    stderrTruncated: options.stderr.truncated,
  };
  if (options.signal !== null) {
    return {
      kind: "signaled",
      name: options.name,
      signal: options.signal,
      timedOut: options.timedOut,
      aborted: options.aborted,
      terminationConfirmed: options.terminationConfirmed,
      ...streams,
    };
  }
  if (options.aborted) {
    return {
      kind: "aborted",
      name: options.name,
      terminationConfirmed: options.terminationConfirmed,
      ...streams,
    };
  }
  if (options.timedOut && !options.terminationConfirmed) {
    return {
      kind: "timed-out",
      name: options.name,
      terminationConfirmed: false,
      ...streams,
    };
  }
  const code = options.exitCode ?? 1;
  return code === 0
    ? {
        kind: "passed",
        name: options.name,
        exitCode: 0,
        terminationConfirmed: true,
        ...streams,
      }
    : {
        kind: "failed",
        name: options.name,
        exitCode: code,
        terminationConfirmed: true,
        ...streams,
      };
}

function waitBoundedSettlement(
  closePromise: Promise<void>,
  graceMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      resolve(false);
    }, graceMs);
    void closePromise.then(() => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(true);
    });
  });
}

type ChildEvent =
  | { readonly kind: "error"; readonly code: string }
  | {
      readonly kind: "close";
      readonly exitCode: number | null;
      readonly signal: NodeJS.Signals | null;
    }
  | {
      readonly kind: "unconfirmed-stop";
      readonly exitCode: number | null;
      readonly signal: NodeJS.Signals | null;
    };

type StopController = {
  readonly markSettled: () => void;
  readonly isSettled: () => boolean;
  readonly isTimedOut: () => boolean;
  readonly isAborted: () => boolean;
  readonly dispose: () => void;
};

function createStopController(options: {
  readonly pid: number | undefined;
  readonly timeoutMs: number;
  readonly graceMs: number;
  readonly signal: AbortSignal | undefined;
  readonly onUnconfirmedStop: () => void;
}): StopController {
  let timedOut = false;
  let aborted = false;
  let settled = false;
  let escalationTimer: ReturnType<typeof setTimeout> | undefined;
  let postKillTimer: ReturnType<typeof setTimeout> | undefined;

  const beginStopLadder = (): void => {
    if (settled || options.pid === undefined) return;
    stopProcess(options.pid, true, "SIGTERM");
    if (escalationTimer === undefined) {
      escalationTimer = setTimeout(() => {
        if (!settled && options.pid !== undefined) {
          stopProcess(options.pid, true, "SIGKILL");
          postKillTimer = setTimeout(() => {
            if (!settled) {
              options.onUnconfirmedStop();
            }
          }, options.graceMs);
        }
      }, options.graceMs);
    }
  };

  const timeoutTimer = setTimeout(() => {
    if (settled) return;
    timedOut = true;
    beginStopLadder();
  }, options.timeoutMs);

  const onAbort = (): void => {
    if (settled) return;
    aborted = true;
    beginStopLadder();
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  return {
    markSettled: () => {
      settled = true;
    },
    isSettled: () => settled,
    isTimedOut: () => timedOut,
    isAborted: () => aborted,
    dispose: () => {
      clearTimeout(timeoutTimer);
      clearTimeout(escalationTimer);
      clearTimeout(postKillTimer);
      options.signal?.removeEventListener("abort", onAbort);
    },
  };
}

export async function runEvalCheck(
  options: RunEvalCheckOptions,
): Promise<EvalCheckRunResult> {
  if (options.signal?.aborted) {
    return {
      kind: "aborted",
      name: options.check.name,
      terminationConfirmed: true,
      ...emptyStreams,
    };
  }

  const { executable, args } = resolveCommand(options.check.command);
  const timeoutMs =
    options.check.timeoutMs ?? options.timeoutMs ?? defaultTimeoutMs;
  const graceMs = options.graceMs ?? defaultGraceMs;
  const maxBytes = options.maxOutputBytes ?? defaultMaxOutputBytes;
  const child = spawn(executable, [...args], {
    cwd: options.cwd,
    env: cleanEnv(options.env),
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });

  const stdoutPromise = captureStream(
    child.stdout,
    maxBytes,
    options.onStdoutLine,
  );
  const stderrPromise = captureStream(child.stderr, maxBytes);
  let triggerUnconfirmedStop: () => void = () => {};
  const controller = createStopController({
    pid: child.pid,
    timeoutMs,
    graceMs,
    signal: options.signal,
    onUnconfirmedStop: () => {
      triggerUnconfirmedStop();
    },
  });

  const childPromise = new Promise<ChildEvent>((resolve) => {
    const settle = (event: ChildEvent): void => {
      if (controller.isSettled()) return;
      controller.markSettled();
      resolve(event);
    };
    triggerUnconfirmedStop = () => {
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      settle({
        kind: "unconfirmed-stop",
        exitCode: child.exitCode,
        signal: child.signalCode,
      });
    };
    child.once("error", (error) => {
      settle({ kind: "error", code: errorCodeOf(error) });
    });
    child.once("close", (code, signal) => {
      settle({
        kind: "close",
        exitCode: code,
        signal: child.signalCode ?? signal,
      });
    });
  });

  const closeVoid = childPromise.then(() => undefined);

  try {
    const outcome = await childPromise;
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
      timedOut: controller.isTimedOut(),
      aborted: controller.isAborted(),
      terminationConfirmed: outcome.kind === "close",
      stdout,
      stderr,
    });
  } finally {
    controller.dispose();
    if (!controller.isSettled() && child.pid !== undefined) {
      stopProcess(child.pid, true, "SIGTERM");
      const stoppedSoft = await waitBoundedSettlement(closeVoid, graceMs);
      if (!stoppedSoft) {
        stopProcess(child.pid, true, "SIGKILL");
        await waitBoundedSettlement(closeVoid, graceMs);
      }
    }
    if (child.pid !== undefined) {
      stopProcess(child.pid, true, "SIGKILL");
    }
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
        ...(options.timeoutMs === undefined
          ? {}
          : { timeoutMs: options.timeoutMs }),
        ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
        ...(options.maxOutputBytes === undefined
          ? {}
          : { maxOutputBytes: options.maxOutputBytes }),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      }),
    );
  }
  return results;
}
