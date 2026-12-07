import { describe, expect, test } from "bun:test";
import type { HistoryEntry } from "../src/history/rules.ts";
import { parseNdjsonEntries } from "../src/history/rules.ts";

function parseSingleCommand(
  command: string,
  overrides: {
    readonly exit?: unknown;
    readonly duration_ns?: unknown;
    readonly author_kind?: unknown;
    readonly shell?: unknown;
  } = {},
): HistoryEntry {
  const row = JSON.stringify({
    timestamp: "2026-12-07T02:00:00.000000000Z",
    command,
    exit: "exit" in overrides ? overrides.exit : 0,
    duration_ns:
      "duration_ns" in overrides ? overrides.duration_ns : 10_000_000,
    author_kind: "author_kind" in overrides ? overrides.author_kind : "user",
    shell: "shell" in overrides ? overrides.shell : "zsh",
  });
  const outcome = parseNdjsonEntries(`${row}\n`);
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) {
    throw new Error("Expected valid ndjson row");
  }
  const entry = outcome.entries[0];
  if (entry === undefined) {
    throw new Error("Expected one parsed history entry");
  }
  return entry;
}

describe("commandShape option terminator privacy boundary", () => {
  test("stops extracting option names after -- while preserving argumentCount", () => {
    const entry = parseSingleCommand("echo -- --customer-secret-123");
    expect(entry.program).toBe("echo");
    expect(entry.optionNames).toEqual([]);
    expect(entry.argumentCount).toBe(2);
  });

  test("preserves options before -- and ignores option-shaped tokens after --", () => {
    const entry = parseSingleCommand(
      "git add -p -- --customer-acme -f --token=secret",
    );
    expect(entry.program).toBe("git");
    expect(entry.optionNames).toEqual(["-p"]);
    expect(entry.argumentCount).toBe(6);
  });

  test("generated commands with arbitrary option-like payloads after -- never leak into optionNames", () => {
    const preOptions = [[], ["-v"], ["--dry-run", "-n"]] as const;
    const postPayloads = [
      ["--secret-tenant-01"],
      ["-x", "--api-key=supersecret"],
      ["--", "--nested-secret"],
    ] as const;

    for (const before of preOptions) {
      for (const after of postPayloads) {
        const command = ["tool", ...before, "--", ...after].join(" ");
        const entry = parseSingleCommand(command);
        expect(entry.program).toBe("tool");
        expect(entry.optionNames).toEqual([...before]);
        expect(entry.argumentCount).toBe(before.length + 1 + after.length);
      }
    }
  });
});

describe("tokenizeCommand empty quoted arguments", () => {
  test("preserves empty double-quoted argument in git commit -m", () => {
    const entry = parseSingleCommand('git commit -m ""');
    expect(entry.program).toBe("git");
    expect(entry.optionNames).toEqual(["-m"]);
    expect(entry.argumentCount).toBe(3);
  });

  test("preserves empty quoted arguments in printf while ignoring repeated whitespace", () => {
    const entry = parseSingleCommand("printf   '%s'   \"\"   ''   ");
    expect(entry.program).toBe("printf");
    expect(entry.optionNames).toEqual([]);
    expect(entry.argumentCount).toBe(3);
  });

  test("generated empty quoted argument counts match across single and double quotes with extra spaces", () => {
    const quoteForms = ['""', "''"] as const;
    for (const quoteForm of quoteForms) {
      for (const count of [1, 2, 3]) {
        const repeatedArgs = Array.from(
          { length: count },
          () => quoteForm,
        ).join("   ");
        const entry = parseSingleCommand(`  cmd   ${repeatedArgs}  `);
        expect(entry.program).toBe("cmd");
        expect(entry.optionNames).toEqual([]);
        expect(entry.argumentCount).toBe(count);
      }
    }
  });
});

describe("normalizeShell prototype-safe lookup", () => {
  test("maps Object.prototype property names to <other>", () => {
    const prototypeKeys = [
      "constructor",
      "toString",
      "__proto__",
      "valueOf",
      "hasOwnProperty",
    ] as const;

    for (const key of prototypeKeys) {
      const entry = parseSingleCommand("git status", { shell: key });
      expect(entry.shell).toBe("<other>");
    }
  });

  test("preserves all five known shells", () => {
    const knownShells = ["zsh", "bash", "fish", "nu", "xonsh"] as const;

    for (const shell of knownShells) {
      const entry = parseSingleCommand("git status", { shell });
      expect(entry.shell).toBe(shell);
    }
  });
});

describe("A6: tokeniser parity with atuin-agent-history.sh and entry fields", () => {
  test("tokeniser and allow-list table matches oracle across quotes, escapes, env assignments, options, de-duplication, and <other>", () => {
    const oracleRows = [
      {
        label: "plain command with short and long options",
        command: "git status --short -b",
        expected: {
          program: "git",
          optionNames: ["--short", "-b"],
          argumentCount: 3,
        },
      },
      {
        label: "single quotes preserve spaces and literal backslashes",
        command: "grep -E 'hello \\world' file.txt",
        expected: {
          program: "grep",
          optionNames: ["-E"],
          argumentCount: 3,
        },
      },
      {
        label: "double quotes preserve spaces and process backslash escapes",
        command: 'echo "hello \\"world\\"" -n',
        expected: {
          program: "echo",
          optionNames: ["-n"],
          argumentCount: 2,
        },
      },
      {
        label:
          "unquoted backslash escapes whitespace and trailing backslash stays literal",
        command: "cp my\\ file.txt dst\\",
        expected: {
          program: "cp",
          optionNames: [],
          argumentCount: 2,
        },
      },
      {
        label: "leading environment assignments are skipped before program",
        command: "FOO=1 BAR_2=secret_val bun test --bail=3",
        expected: {
          program: "bun",
          optionNames: ["--bail"],
          argumentCount: 2,
        },
      },
      {
        label:
          "only environment assignments yields <other> with zero arguments",
        command: "API_KEY=secret TOKEN=123",
        expected: {
          program: "<other>",
          optionNames: [],
          argumentCount: 0,
        },
      },
      {
        label: "long option with =value strips value and de-duplicates",
        command:
          "curl --header=Auth:secret --header=Accept:json -s -s --url=https://example.invalid",
        expected: {
          program: "curl",
          optionNames: ["--header", "-s", "--url"],
          argumentCount: 5,
        },
      },
      {
        label: "long option with multiline =value preserves option name",
        command: 'git commit --message="a\nb"',
        expected: {
          program: "git",
          optionNames: ["--message"],
          argumentCount: 2,
        },
      },
      {
        label:
          "combined short flags like -la are not extracted as single-letter options",
        command: "ls -la -h --all",
        expected: {
          program: "ls",
          optionNames: ["-h", "--all"],
          argumentCount: 3,
        },
      },
      {
        label: "path-qualified program is rejected to <other>",
        command: "/tools/bin/custom-tool --flag arg",
        expected: {
          program: "<other>",
          optionNames: ["--flag"],
          argumentCount: 2,
        },
      },
      {
        label:
          "program with allowed punctuation (. _ + -) up to 64 chars is kept",
        command: "g++_14.2-beta -O --std=c++23 main.cc",
        expected: {
          program: "g++_14.2-beta",
          optionNames: ["-O", "--std"],
          argumentCount: 3,
        },
      },
      {
        label: "program longer than 64 characters becomes <other>",
        command: `${"a".repeat(65)} --flag`,
        expected: {
          program: "<other>",
          optionNames: ["--flag"],
          argumentCount: 1,
        },
      },
      {
        label:
          "empty or whitespace command becomes <other> with zero arguments",
        command: "   \t  ",
        expected: {
          program: "<other>",
          optionNames: [],
          argumentCount: 0,
        },
      },
    ] as const;

    for (const row of oracleRows) {
      const entry = parseSingleCommand(row.command);
      expect({
        program: entry.program,
        optionNames: entry.optionNames,
        argumentCount: entry.argumentCount,
      }).toEqual(row.expected);
    }
  });

  test("entry rows map exit, outcome, durationMs, author, and shell across all edge cases", () => {
    const exitCases = [
      {
        exit: 0,
        duration_ns: 15_600_000,
        expected: { exit: 0, outcome: "success", durationMs: 16 },
      },
      {
        exit: 1,
        duration_ns: 15_400_000,
        expected: { exit: 1, outcome: "failure", durationMs: 15 },
      },
      {
        exit: 127,
        duration_ns: 0,
        expected: { exit: 127, outcome: "failure", durationMs: 0 },
      },
      {
        exit: -1,
        duration_ns: 99_000_000,
        expected: { exit: -1, outcome: "running", durationMs: null },
      },
      {
        exit: -2,
        duration_ns: 5_000_000,
        expected: { exit: -2, outcome: "unknown", durationMs: 5 },
      },
      {
        exit: 1.5,
        duration_ns: 2_500_000,
        expected: { exit: null, outcome: "unknown", durationMs: 3 },
      },
      {
        exit: "0",
        duration_ns: -5,
        expected: { exit: null, outcome: "unknown", durationMs: null },
      },
      {
        exit: null,
        duration_ns: "fast",
        expected: { exit: null, outcome: "unknown", durationMs: null },
      },
    ] as const;

    for (const item of exitCases) {
      const entry = parseSingleCommand("git status", {
        exit: item.exit,
        duration_ns: item.duration_ns,
      });
      expect({
        exit: entry.exit,
        outcome: entry.outcome,
        durationMs: entry.durationMs,
      }).toEqual(item.expected);
    }

    expect(
      parseSingleCommand("git status", { author_kind: "user" }).author,
    ).toBe("user");
    expect(
      parseSingleCommand("git status", { author_kind: "agent" }).author,
    ).toBe("agent");
    expect(parseSingleCommand("git status", { author_kind: null }).author).toBe(
      "unknown",
    );
    expect(
      parseSingleCommand("git status", { author_kind: undefined }).author,
    ).toBe("unknown");
    expect(
      parseSingleCommand("git status", { author_kind: "robot" }).author,
    ).toBe("unknown");
    expect(parseSingleCommand("git status", { author_kind: 42 }).author).toBe(
      "unknown",
    );

    expect(parseSingleCommand("git status", { shell: "tcsh" }).shell).toBe(
      "<other>",
    );
    expect(parseSingleCommand("git status", { shell: null }).shell).toBe(
      "<other>",
    );
    expect(parseSingleCommand("git status", { shell: 123 }).shell).toBe(
      "<other>",
    );
  });
});
