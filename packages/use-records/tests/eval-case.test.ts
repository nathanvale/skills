import { describe, expect, test } from "bun:test";
import type { EvalCase } from "../src/index.ts";
import { parseEvalCase } from "../src/index.ts";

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
