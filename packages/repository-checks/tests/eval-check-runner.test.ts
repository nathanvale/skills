import { describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runEvalCheck, runEvalChecks, testFolder } from "@repo/test-support";

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code: unknown = Reflect.get(Object(error), "code");
    return code !== "ESRCH";
  }
}

function waitForEsrch(pid: number, timeoutMs: number): Promise<void> {
  if (!isProcessAlive(pid)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const deadlineTimer = setTimeout(() => {
      clearInterval(pollTimer);
      reject(
        new Error(
          `Process ${String(pid)} remained alive after ${String(timeoutMs)}ms (expected ESRCH).`,
        ),
      );
    }, timeoutMs);
    const pollTimer = setInterval(() => {
      if (!isProcessAlive(pid)) {
        clearInterval(pollTimer);
        clearTimeout(deadlineTimer);
        resolve();
      }
    }, 25);
  });
}

function killProcessGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    const code: unknown = Reflect.get(Object(error), "code");
    if (code !== "ESRCH") throw error;
  }
}

describe("runEvalCheck", () => {
  test("passes explicit env and injects --no-env-file for bun checks", async () => {
    const folder = testFolder("eval-check-env");
    try {
      writeFileSync(join(folder, ".env"), "EVAL_PROBE_DOTENV=leaked\n");
      writeFileSync(
        join(folder, "probe.ts"),
        [
          'const leaked = process.env.EVAL_PROBE_DOTENV ?? "absent";',
          'const explicit = process.env.EVAL_PROBE_EXPLICIT ?? "absent";',
          "console.log(`${leaked}:${explicit}`);",
        ].join("\n"),
      );

      const result = await runEvalCheck({
        check: { name: "env-probe", command: ["bun", "probe.ts"] },
        cwd: folder,
        env: { ...process.env, EVAL_PROBE_EXPLICIT: "present" },
      });
      expect(result.kind).toBe("passed");
      if (result.kind !== "passed") return;
      expect(result.stdout.trim()).toBe("absent:present");
      expect(result.terminationConfirmed).toBe(true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("drains stdout and stderr concurrently past maxOutputBytes and trims split UTF-8 characters", async () => {
    const folder = testFolder("eval-check-utf8-cap");
    try {
      writeFileSync(
        join(folder, "flood.ts"),
        [
          'process.stderr.write("e".repeat(20_000));',
          'process.stdout.write("a".repeat(9) + "😀".repeat(5_000));',
        ].join("\n"),
      );

      const result = await runEvalCheck({
        check: { name: "utf8-flood", command: ["bun", "flood.ts"] },
        cwd: folder,
        env: { ...process.env },
        maxOutputBytes: 11,
      });
      expect(result.kind).toBe("passed");
      if (result.kind !== "passed") return;
      expect(result.stdoutTruncated).toBe(true);
      expect(result.stderrTruncated).toBe(true);
      expect(result.stdout).toBe("aaaaaaaaa");
      expect(result.stdout.includes("\uFFFD")).toBe(false);
      expect(Buffer.byteLength(result.stdout, "utf8")).toBeLessThanOrEqual(11);
      expect(Buffer.byteLength(result.stderr, "utf8")).toBeLessThanOrEqual(11);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("bounds line observer buffer at maxOutputBytes when a child writes one unbounded line with no newline", async () => {
    const folder = testFolder("eval-check-observer-cap");
    const cap = 64;
    try {
      writeFileSync(
        join(folder, "unbounded-line.ts"),
        'for (let index = 0; index < 200; index += 1) { process.stdout.write("x".repeat(512)); }\n',
      );
      writeFileSync(
        join(folder, "unbounded-utf8-line.ts"),
        'process.stdout.write("a".repeat(62) + "😀".repeat(5_000));\n',
      );

      const asciiLines: string[] = [];
      const asciiResult = await runEvalCheck({
        check: {
          name: "unbounded-ascii",
          command: ["bun", "unbounded-line.ts"],
        },
        cwd: folder,
        env: { ...process.env },
        maxOutputBytes: cap,
        onStdoutLine: (line) => {
          asciiLines.push(line);
        },
      });
      expect(asciiResult.kind).toBe("passed");
      if (asciiResult.kind !== "passed") return;
      expect(asciiResult.stdoutTruncated).toBe(true);
      expect(asciiLines.length).toBe(1);
      for (const line of asciiLines) {
        expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(cap);
      }

      const utf8Lines: string[] = [];
      const utf8Result = await runEvalCheck({
        check: {
          name: "unbounded-utf8",
          command: ["bun", "unbounded-utf8-line.ts"],
        },
        cwd: folder,
        env: { ...process.env },
        maxOutputBytes: cap,
        onStdoutLine: (line) => {
          utf8Lines.push(line);
        },
      });
      expect(utf8Result.kind).toBe("passed");
      if (utf8Result.kind !== "passed") return;
      expect(utf8Result.stdoutTruncated).toBe(true);
      expect(utf8Lines).toEqual(["a".repeat(62)]);
      expect(utf8Lines[0]?.includes("\uFFFD")).toBe(false);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("returns aborted immediately when AbortSignal is already aborted", async () => {
    const folder = testFolder("eval-check-pre-aborted");
    const controller = new AbortController();
    controller.abort();
    try {
      const result = await runEvalCheck({
        check: {
          name: "skipped",
          command: ["bun", "-e", "console.log('ran')"],
        },
        cwd: folder,
        env: { ...process.env },
        signal: controller.signal,
      });
      expect(result.kind).toBe("aborted");
      if (result.kind !== "aborted") return;
      expect(result.stdout).toBe("");
      expect(result.terminationConfirmed).toBe(true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("stops a SIGTERM-ignoring process group after ready barrier and reaps grandchildren (ESRCH)", async () => {
    const folder = testFolder("eval-check-ladder");
    try {
      writeFileSync(
        join(folder, "trap-and-spawn.ts"),
        [
          'import { spawn } from "node:child_process";',
          'process.on("SIGTERM", () => {});',
          'const grand = spawn(process.execPath, ["-e", "setInterval(() => {}, 30_000)"], { stdio: "ignore" });',
          "process.stdout.write(`grandchild=${String(grand.pid)}\\nready\\n`);",
          "setInterval(() => {}, 30_000);",
        ].join("\n"),
      );

      let grandchildPid: number | null = null;
      const controller = new AbortController();
      const result = await runEvalCheck({
        check: {
          name: "trap-sigterm",
          command: ["bun", "trap-and-spawn.ts"],
          timeoutMs: 10_000,
        },
        cwd: folder,
        env: { ...process.env },
        graceMs: 120,
        signal: controller.signal,
        onStdoutLine: (line) => {
          if (line.startsWith("grandchild=")) {
            grandchildPid = Number(line.slice("grandchild=".length));
          }
          if (line === "ready") {
            controller.abort();
          }
        },
      });
      expect(result.kind).toBe("signaled");
      if (result.kind !== "signaled") return;
      expect(result.aborted).toBe(true);
      expect(result.signal).toBe("SIGKILL");
      expect(result.terminationConfirmed).toBe(true);
      expect(grandchildPid).not.toBeNull();
      if (grandchildPid !== null) {
        await waitForEsrch(grandchildPid, 3_000);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("times out a hanging child via SIGTERM -> grace -> SIGKILL and reports timedOut", async () => {
    const folder = testFolder("eval-check-timeout");
    try {
      writeFileSync(
        join(folder, "hang.ts"),
        [
          'process.on("SIGTERM", () => {});',
          "setInterval(() => {}, 30_000);",
        ].join("\n"),
      );

      const result = await runEvalCheck({
        check: { name: "hang", command: ["bun", "hang.ts"], timeoutMs: 120 },
        cwd: folder,
        env: { ...process.env },
        graceMs: 80,
      });
      expect(result.kind).toBe("signaled");
      if (result.kind !== "signaled") return;
      expect(result.timedOut).toBe(true);
      expect(result.terminationConfirmed).toBe(true);
      expect(["SIGTERM", "SIGKILL"]).toContain(result.signal);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("returns a timed-out outcome with terminationConfirmed false when a detached grandchild holds stdout open", async () => {
    const folder = testFolder("eval-check-detached-holder");
    let grandchildPid: number | null = null;
    try {
      writeFileSync(
        join(folder, "detached-holder.ts"),
        [
          'import { spawn } from "node:child_process";',
          'const grand = spawn(process.execPath, ["-e", "setTimeout(() => {}, 15_000)"], { detached: true, stdio: ["ignore", 1, 2] });',
          "process.stdout.write(`grandchild=${String(grand.pid)}\\nready\\n`);",
          "setTimeout(() => {}, 15_000);",
        ].join("\n"),
      );

      const result = await runEvalCheck({
        check: {
          name: "detached-holder",
          command: ["bun", "detached-holder.ts"],
          timeoutMs: 300,
        },
        cwd: folder,
        env: { ...process.env },
        graceMs: 80,
        onStdoutLine: (line) => {
          if (line.startsWith("grandchild=")) {
            grandchildPid = Number(line.slice("grandchild=".length));
          }
        },
      });
      expect(grandchildPid).not.toBeNull();
      expect(
        result.kind === "timed-out" ||
          (result.kind === "signaled" && result.timedOut),
      ).toBe(true);
      if (result.kind === "timed-out" || result.kind === "signaled") {
        expect(result.terminationConfirmed).toBe(false);
      }
    } finally {
      if (grandchildPid !== null) {
        killProcessGroup(grandchildPid);
      }
      rmSync(folder, { recursive: true, force: true });
    }
  }, 3_000);

  test("classifies a check that traps SIGTERM and exits 0 after timeout as timed-out, while fast exit 0 stays passed", async () => {
    const folder = testFolder("eval-check-timeout-exit-zero");
    try {
      writeFileSync(
        join(folder, "trap-exit-zero.ts"),
        [
          'process.on("SIGTERM", () => { process.exit(0); });',
          "setTimeout(() => {}, 15_000);",
        ].join("\n"),
      );
      writeFileSync(join(folder, "fast-zero.ts"), "process.exitCode = 0;\n");

      const lateExit = await runEvalCheck({
        check: {
          name: "trap-exit-zero",
          command: ["bun", "trap-exit-zero.ts"],
          timeoutMs: 300,
        },
        cwd: folder,
        env: { ...process.env },
        graceMs: 500,
      });
      expect(lateExit.kind).toBe("timed-out");
      if (lateExit.kind === "timed-out") {
        expect(lateExit.terminationConfirmed).toBe(true);
      }

      const fastExit = await runEvalCheck({
        check: {
          name: "fast-zero",
          command: ["bun", "fast-zero.ts"],
          timeoutMs: 5_000,
        },
        cwd: folder,
        env: { ...process.env },
      });
      expect(fastExit.kind).toBe("passed");
      if (fastExit.kind === "passed") {
        expect(fastExit.exitCode).toBe(0);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("reports failed exit code and spawn-error ENOENT without throwing through runEvalChecks", async () => {
    const folder = testFolder("eval-check-fail");
    try {
      writeFileSync(join(folder, "fail.ts"), "process.exitCode = 7;\n");

      const results = await runEvalChecks({
        checks: [
          { name: "fails", command: ["bun", "fail.ts"] },
          { name: "missing-bin", command: ["/nonexistent/eval-check-bin"] },
        ],
        cwd: folder,
        env: { ...process.env },
      });
      expect(results.length).toBe(2);
      expect(results[0]?.kind).toBe("failed");
      if (results[0]?.kind === "failed") expect(results[0].exitCode).toBe(7);
      expect(results[1]).toEqual({
        kind: "spawn-error",
        name: "missing-bin",
        code: "ENOENT",
      });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
