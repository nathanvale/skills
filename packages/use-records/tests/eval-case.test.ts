import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { importEvalCaseModule, testFolder } from "@repo/test-support";
import type { EvalCase } from "../src/index.ts";
import { loadEvalCase, parseEvalCase } from "../src/index.ts";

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

describe("loadEvalCase", () => {
  const validCaseSource = [
    "export const evalCase = {",
    '  skill: "bun-design",',
    '  rule: "decide.isolate-env-and-entry",',
    '  prompt: "Disable dotenv autoload.",',
    '  starter: "starter",',
    '  checks: [{ name: "smoke", command: ["bun", "-e", "process.exit(0)"] }],',
    "  turnLimit: 10,",
    "} as const;",
  ].join("\n");

  test("loads a valid case.ts inside the resolved pack", async () => {
    const pack = testFolder("load-eval-case-ok");
    const caseDir = join(pack, "example-case");
    try {
      mkdirSync(caseDir, { recursive: true });
      writeFileSync(join(caseDir, "case.ts"), validCaseSource);
      const loaded = await loadEvalCase({
        packRoot: pack,
        caseDir,
        loadModule: importEvalCaseModule,
      });
      expect(loaded.ok).toBe(true);
      if (!loaded.ok) return;
      expect(loaded.value.skill.value).toBe("bun-design");
      expect(loaded.value.rule.value).toBe("decide.isolate-env-and-entry");
      expect(loaded.value.turnLimit.value).toBe(10);
    } finally {
      rmSync(pack, { recursive: true, force: true });
    }
  });

  test("refuses symlinked case.ts, symlinked case folder, and path outside packRoot", async () => {
    const pack = testFolder("load-eval-case-pack");
    const outside = testFolder("load-eval-case-outside");
    try {
      const outsideCaseDir = join(outside, "real-case");
      mkdirSync(outsideCaseDir, { recursive: true });
      const outsideFile = join(outsideCaseDir, "case.ts");
      writeFileSync(outsideFile, validCaseSource);

      const escaped = await loadEvalCase({
        packRoot: pack,
        caseDir: outsideCaseDir,
        loadModule: importEvalCaseModule,
      });
      expect(escaped.ok).toBe(false);

      const symlinkCaseDir = join(pack, "linked-dir");
      symlinkSync(outsideCaseDir, symlinkCaseDir);
      const fromLinkedDir = await loadEvalCase({
        packRoot: pack,
        caseDir: symlinkCaseDir,
        loadModule: importEvalCaseModule,
      });
      expect(fromLinkedDir.ok).toBe(false);

      const fileLinkCaseDir = join(pack, "linked-file-case");
      mkdirSync(fileLinkCaseDir, { recursive: true });
      symlinkSync(outsideFile, join(fileLinkCaseDir, "case.ts"));
      const fromLinkedFile = await loadEvalCase({
        packRoot: pack,
        caseDir: fileLinkCaseDir,
        loadModule: importEvalCaseModule,
      });
      expect(fromLinkedFile.ok).toBe(false);
    } finally {
      rmSync(pack, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  test("loads a case just under the 65536-byte limit and refuses oversized cases with eval-case-too-large instead of a JSON parse error", async () => {
    const caseLimitBytes = 65_536;
    const pack = testFolder("load-eval-case-size-bound");
    const makeCase = (promptLength: number) => ({
      skill: "bun-design",
      rule: "decide.isolate-env-and-entry",
      prompt: "p".repeat(promptLength),
      starter: "starter",
      checks: [
        {
          name: "smoke",
          command: ["bun", "-e", "process.exit(0)"],
          timeoutMs: 30_000,
        },
      ],
      turnLimit: 10,
    });
    const baseBytes = Buffer.byteLength(JSON.stringify(makeCase(0)), "utf8");
    const justUnderCase = makeCase(caseLimitBytes - baseBytes - 1);
    const justOverCase = makeCase(caseLimitBytes - baseBytes + 1);
    const wayOverCase = makeCase(caseLimitBytes + 10_000);

    try {
      const underDir = join(pack, "under-limit");
      mkdirSync(underDir, { recursive: true });
      writeFileSync(
        join(underDir, "case.ts"),
        `export const evalCase = ${JSON.stringify(justUnderCase)} as const;\n`,
      );
      const loadedUnder = await loadEvalCase({
        packRoot: pack,
        caseDir: underDir,
        loadModule: importEvalCaseModule,
      });
      expect(loadedUnder.ok).toBe(true);

      for (const [folderName, rawCase] of [
        ["just-over-limit", justOverCase],
        ["way-over-limit", wayOverCase],
      ] as const) {
        const overDir = join(pack, folderName);
        mkdirSync(overDir, { recursive: true });
        writeFileSync(
          join(overDir, "case.ts"),
          `export const evalCase = ${JSON.stringify(rawCase)} as const;\n`,
        );
        const loadedOver = await loadEvalCase({
          packRoot: pack,
          caseDir: overDir,
          loadModule: importEvalCaseModule,
        });
        expect(loadedOver.ok).toBe(false);
        if (!loadedOver.ok) {
          expect(loadedOver.reason).toContain("eval-case-too-large");
          expect(loadedOver.reason).not.toContain("JSON");
        }
      }

      const parsedOver = parseEvalCase(justOverCase);
      expect(parsedOver.ok).toBe(false);
      if (!parsedOver.ok) {
        expect(parsedOver.reason).toContain("eval-case-too-large");
      }
    } finally {
      rmSync(pack, { recursive: true, force: true });
    }
  });
});
