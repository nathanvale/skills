import { describe, expect, test } from "bun:test";
import type { HistoryEntry } from "../src/history/rules.ts";
import { parseNdjsonEntries } from "../src/history/rules.ts";

function parseSingleCommand(
  command: string,
  overrides: { readonly shell?: string } = {},
): HistoryEntry {
  const row = JSON.stringify({
    timestamp: "2026-12-07T02:00:00.000000000Z",
    command,
    exit: 0,
    duration_ns: 10_000_000,
    author_kind: "user",
    shell: overrides.shell ?? "zsh",
  });
  const outcome = parseNdjsonEntries(`${row}\n`, { requestedAuthor: "user" });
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
