import { spawn } from "node:child_process";
import type { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { stopProcess } from "./test-run.ts";

export type EvalCheckSpec = {
  readonly name: string;
  readonly command: readonly [string, ...string[]];
  readonly timeoutMs?: number;
};

type CapturedStreams = {
  readonly stdout: string;
  readonly stderr: string;
  readonly stdoutTruncated: boolean;
  readonly stderrTruncated: boolean;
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

type CappedCapture =
  | { readonly ok: true; readonly text: string; readonly truncated: boolean }
  | { readonly ok: false; readonly code: string };

const defaultTimeoutMs = 30_000;
const defaultGraceMs = 2_000;
const defaultMaxOutputBytes = 65_536;
const emptyStreams: CapturedStreams = {
  stdout: "",
  stderr: "",
  stdoutTruncated: false,
  stderrTruncated: false,
};

function errorCodeOf(error: unknown): string {
  const code: unknown = Reflect.get(Object(error), "code");
  return typeof code === "string" && code.length > 0 ? code : "UNKNOWN";
}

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

function utf8SequenceLength(leadByte: number): number {
  if ((leadByte & 0x80) === 0) return 1;
  if ((leadByte & 0xe0) === 0xc0) return 2;
  if ((leadByte & 0xf0) === 0xe0) return 3;
  if ((leadByte & 0xf8) === 0xf0) return 4;
  return 0;
}

function trimIncompleteUtf8(bytes: Buffer): Buffer {
  if (bytes.length === 0) return bytes;
  let leadIndex = bytes.length - 1;
  const minIndex = Math.max(0, bytes.length - 4);
  while (leadIndex > minIndex && ((bytes[leadIndex] ?? 0) & 0xc0) === 0x80) {
    leadIndex -= 1;
  }
  const expected = utf8SequenceLength(bytes[leadIndex] ?? 0);
  if (expected === 0) return bytes.subarray(0, leadIndex);
  return bytes.length - leadIndex < expected
    ? bytes.subarray(0, leadIndex)
    : bytes;
}

function createLineObserver(onLine?: (line: string) => void): {
  readonly push: (chunk: Buffer) => void;
  readonly flush: () => void;
} {
  if (onLine === undefined) return { push: () => {}, flush: () => {} };
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let pending = "";
  const emitLines = (text: string): void => {
    pending += text;
    let newlineIndex = pending.indexOf("\n");
    while (newlineIndex >= 0) {
      onLine(pending.slice(0, newlineIndex).replace(/\r$/, ""));
      pending = pending.slice(newlineIndex + 1);
      newlineIndex = pending.indexOf("\n");
    }
  };
  return {
    push: (chunk) => emitLines(decoder.decode(chunk, { stream: true })),
    flush: () => {
      emitLines(decoder.decode());
      if (pending.length > 0) {
        onLine(pending.replace(/\r$/, ""));
        pending = "";
      }
    },
  };
}

function captureStream(
  stream: Readable,
  maxBytes: number,
  onLine?: (line: string) => void,
): Promise<CappedCapture> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let collected = 0;
    let truncated = false;
    let done = false;
    const observer = createLineObserver(onLine);
    const finish = (result: CappedCapture): void => {
      if (done) return;
      done = true;
      resolve(result);
    };

    stream.on("data", (chunk: Buffer | string) => {
      const bytes =
        typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      observer.push(bytes);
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

    stream.once("error", (error) => {
      finish({ ok: false, code: errorCodeOf(error) });
    });

    const complete = (): void => {
      observer.flush();
      const joined = Buffer.concat(chunks);
      const validUtf8 = truncated ? trimIncompleteUtf8(joined) : joined;
      finish({ ok: true, text: validUtf8.toString("utf8"), truncated });
    };

    stream.once("end", complete);
    stream.once("close", complete);
  });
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
}): StopController {
  let timedOut = false;
  let aborted = false;
  let settled = false;
  let escalationTimer: ReturnType<typeof setTimeout> | undefined;

  const beginStopLadder = (): void => {
    if (settled || options.pid === undefined) return;
    stopProcess(options.pid, true, "SIGTERM");
    if (escalationTimer === undefined) {
      escalationTimer = setTimeout(() => {
        if (!settled && options.pid !== undefined) {
          stopProcess(options.pid, true, "SIGKILL");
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
  const controller = createStopController({
    pid: child.pid,
    timeoutMs,
    graceMs,
    signal: options.signal,
  });

  const childPromise = new Promise<ChildEvent>((resolve) => {
    child.once("error", (error) => {
      controller.markSettled();
      resolve({ kind: "error", code: errorCodeOf(error) });
    });
    child.once("close", (code, signal) => {
      controller.markSettled();
      resolve({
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
      terminationConfirmed: true,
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

export async function importEvalCaseModule(caseFile: string): Promise<unknown> {
  return import(pathToFileURL(caseFile).href);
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
