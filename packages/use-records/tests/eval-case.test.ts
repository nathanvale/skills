import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import type { EvalCase } from "../src/index.ts";
import { parseEvalCase } from "../src/index.ts";
import { runEvalCheck, runEvalChecks } from "./support/testing.ts";

const validRawCase = {
  skill: "bun-design",
  rule: "decide.isolate-env-and-entry",
  prompt: "Fix the CLI so cwd dotenv files do not override its config.",
  starter: "starter",
  checks: [
    {
      name: "ignores-cwd-dotenv",
      command: ["bun", "test"],
      timeoutMs: 5_000,
    },
  ],
  turnLimit: 12,
} as const satisfies EvalCase;

describe("parseEvalCase", () => {
  test("parses a valid EvalCase into branded skill, rule, turnLimit and timeoutMs", () => {
    const parsed = parseEvalCase(validRawCase);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.skill.value).toBe("bun-design");
    expect(parsed.value.rule.value).toBe("decide.isolate-env-and-entry");
    expect(parsed.value.turnLimit.value).toBe(12);
    expect(parsed.value.checks[0].name).toBe("ignores-cwd-dotenv");
    expect(parsed.value.checks[0].command).toEqual(["bun", "test"]);
    expect(parsed.value.checks[0].timeoutMs.value).toBe(5_000);
  });

  test("applies default timeoutMs when omitted", () => {
    const withoutTimeout = {
      ...validRawCase,
      checks: [{ name: "smoke", command: ["bun", "test"] }],
    };
    const parsed = parseEvalCase(withoutTimeout);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.checks[0].timeoutMs.value).toBe(30_000);
  });

  const refusals: readonly (readonly [string, unknown, string])[] = [
    ["non-object", null, "EvalCase must be an object."],
    ["array", [], "EvalCase must be an object."],
    ["invalid skill", { ...validRawCase, skill: "Bad_Skill" }, "skill"],
    ["invalid rule", { ...validRawCase, rule: "other.thing" }, "rule"],
    ["empty prompt", { ...validRawCase, prompt: "   " }, "prompt"],
    [
      "starter with path traversal",
      { ...validRawCase, starter: "../escape" },
      "starter",
    ],
    ["starter with slash", { ...validRawCase, starter: "a/b" }, "starter"],
    ["turnLimit zero", { ...validRawCase, turnLimit: 0 }, "turnLimit"],
    ["turnLimit fractional", { ...validRawCase, turnLimit: 2.5 }, "turnLimit"],
    ["empty checks", { ...validRawCase, checks: [] }, "checks"],
    [
      "check with empty name",
      {
        ...validRawCase,
        checks: [{ name: "  ", command: ["bun", "test"] }],
      },
      "checks[0].name",
    ],
    [
      "check with empty command",
      {
        ...validRawCase,
        checks: [{ name: "c", command: [] }],
      },
      "checks[0].command",
    ],
    [
      "check invoking sh -c",
      {
        ...validRawCase,
        checks: [{ name: "c", command: ["sh", "-c", "echo hi"] }],
      },
      "checks[0].command",
    ],
    [
      "check invoking /bin/bash -c",
      {
        ...validRawCase,
        checks: [{ name: "c", command: ["/bin/bash", "-c", "echo hi"] }],
      },
      "checks[0].command",
    ],
    [
      "check timeoutMs zero",
      {
        ...validRawCase,
        checks: [{ name: "c", command: ["bun", "test"], timeoutMs: 0 }],
      },
      "checks[0].timeoutMs",
    ],
    [
      "check timeoutMs exceeding 32-bit timer cap",
      {
        ...validRawCase,
        checks: [
          {
            name: "c",
            command: ["bun", "test"],
            timeoutMs: 2_147_483_648,
          },
        ],
      },
      "checks[0].timeoutMs",
    ],
  ];

  test.each(refusals)("refuses %s", (_label, input, expectedFragment) => {
    const parsed = parseEvalCase(input);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toContain(expectedFragment);
  });

  test("validates turnLimit boundaries across generated inputs", () => {
    for (const bad of [-10, -1, 0, 1001, 10_000, Number.NaN, Infinity]) {
      const parsed = parseEvalCase({ ...validRawCase, turnLimit: bad });
      expect(parsed.ok).toBe(false);
    }
    for (const good of [1, 2, 10, 50, 1000]) {
      const parsed = parseEvalCase({ ...validRawCase, turnLimit: good });
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.value.turnLimit.value).toBe(good);
    }
  });
});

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
      const parsed = parseEvalCase({
        ...validRawCase,
        checks: [{ name: "env-probe", command: ["bun", "probe.ts"] }],
      });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const result = await runEvalCheck({
        check: parsed.value.checks[0],
        cwd: folder,
        env: { ...process.env, EVAL_PROBE_EXPLICIT: "present" },
      });
      expect(result.kind).toBe("passed");
      if (result.kind !== "passed") return;
      expect(result.stdout.trim()).toBe("absent:present");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("caps stdout and stderr without deadlocking the child", async () => {
    const folder = testFolder("eval-check-cap");
    try {
      writeFileSync(
        join(folder, "flood.ts"),
        [
          'process.stdout.write("a".repeat(20_000));',
          'process.stderr.write("e".repeat(20_000));',
        ].join("\n"),
      );
      const parsed = parseEvalCase({
        ...validRawCase,
        checks: [{ name: "flood", command: ["bun", "flood.ts"] }],
      });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const result = await runEvalCheck({
        check: parsed.value.checks[0],
        cwd: folder,
        env: { ...process.env },
        maxOutputBytes: 256,
      });
      expect(result.kind).toBe("passed");
      if (result.kind !== "passed") return;
      expect(result.stdoutTruncated).toBe(true);
      expect(result.stderrTruncated).toBe(true);
      expect(Buffer.byteLength(result.stdout, "utf8")).toBeLessThanOrEqual(256);
      expect(Buffer.byteLength(result.stderr, "utf8")).toBeLessThanOrEqual(256);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("kills a timed-out detached process group including grandchildren and reports signaled", async () => {
    const folder = testFolder("eval-check-timeout");
    const childPidFile = join(folder, "grandchild.pid");
    try {
      writeFileSync(
        join(folder, "hang.ts"),
        [
          'import { spawn } from "node:child_process";',
          'import { writeFileSync } from "node:fs";',
          `const grand = spawn(process.execPath, ["-e", "setInterval(() => {}, 10_000)"], { stdio: "ignore" });`,
          `writeFileSync(${JSON.stringify(childPidFile)}, String(grand.pid));`,
          "setInterval(() => {}, 10_000);",
        ].join("\n"),
      );
      const parsed = parseEvalCase({
        ...validRawCase,
        checks: [
          {
            name: "hang",
            command: ["bun", "hang.ts"],
            timeoutMs: 400,
          },
        ],
      });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const result = await runEvalCheck({
        check: parsed.value.checks[0],
        cwd: folder,
        env: { ...process.env },
        graceMs: 150,
      });
      expect(result.kind).toBe("signaled");
      if (result.kind !== "signaled") return;
      expect(result.timedOut).toBe(true);
      expect(["SIGTERM", "SIGKILL"]).toContain(result.signal);

      if (existsSync(childPidFile)) {
        const grandchildPid = Number(readFileSync(childPidFile, "utf8").trim());
        expect(Number.isInteger(grandchildPid)).toBe(true);
        let alive = true;
        try {
          process.kill(grandchildPid, 0);
        } catch {
          alive = false;
        }
        expect(alive).toBe(false);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test("reports failed exit code and spawn-error ENOENT cleanly through runEvalChecks", async () => {
    const folder = testFolder("eval-check-fail");
    try {
      writeFileSync(join(folder, "fail.ts"), "process.exitCode = 7;\n");
      const parsed = parseEvalCase({
        ...validRawCase,
        checks: [
          { name: "fails", command: ["bun", "fail.ts"] },
          { name: "missing-bin", command: ["/nonexistent/eval-check-bin"] },
        ],
      });
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const results = await runEvalChecks({
        checks: parsed.value.checks,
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
