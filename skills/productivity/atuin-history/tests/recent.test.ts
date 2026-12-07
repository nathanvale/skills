import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createAtuinHistoryCli } from "../src/cli.ts";
import {
  createFakeAtuinHarness,
  makeFixtureEntry,
} from "./support/fake-atuin.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ENTRY_KEYS = [
  "time",
  "exit",
  "outcome",
  "durationMs",
  "author",
  "shell",
  "location",
  "program",
  "optionNames",
  "argumentCount",
] as const;

type ParsedEnvelope = {
  readonly commandIdentity: string;
  readonly causeCode: string;
  readonly exitCode: number;
  readonly data: unknown;
};

function parseEnvelope(stdout: string): ParsedEnvelope {
  const parsed: unknown = JSON.parse(stdout);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Expected JSON envelope object, got: ${stdout}`);
  }
  const result: unknown = Reflect.get(parsed, "result");
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    throw new Error(`Expected result object in envelope, got: ${stdout}`);
  }
  const commandIdentity: unknown = Reflect.get(result, "commandIdentity");
  const causeCode: unknown = Reflect.get(result, "causeCode");
  const exitCode: unknown = Reflect.get(result, "exitCode");
  const data: unknown = Reflect.get(result, "data");
  if (
    typeof commandIdentity !== "string" ||
    typeof causeCode !== "string" ||
    typeof exitCode !== "number"
  ) {
    throw new Error(`Malformed envelope result: ${stdout}`);
  }
  return { commandIdentity, causeCode, exitCode, data };
}

describe("A1: recent rows and argv", () => {
  test("default recent passes exact Atuin argv with --include-duplicates and emits schemaVersion 3 entry fields only", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [
        makeFixtureEntry({
          timestamp: "2026-12-07T02:00:00.000000000Z",
          command: "git status --short -b",
          exit: 0,
          duration_ns: 15_600_000,
          shell: "zsh",
          author_kind: null,
        }),
      ],
    });
    try {
      const run = harness.runBundle(["recent", "--json"]);
      expect({
        exitCode: run.exitCode,
        stderr: run.stderr,
        stdout: run.exitCode === 0 ? "" : run.stdout,
      }).toEqual({
        exitCode: 0,
        stderr: "",
        stdout: "",
      });

      const logs = harness.readLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0]?.argv).toEqual([
        "search",
        "--style",
        "ndjson",
        "--search-mode",
        "fulltext",
        "--filter-mode",
        "global",
        "--author",
        "$all-user",
        "--limit",
        "20",
        "--include-duplicates",
      ]);

      const envelope = parseEnvelope(run.stdout);
      expect(envelope.commandIdentity).toBe("atuin-history.recent");
      expect(envelope.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(envelope.data).toEqual({
        schemaVersion: 3,
        entries: [
          {
            time: "2026-12-07T02:00:00.000000000Z",
            exit: 0,
            outcome: "success",
            durationMs: 16,
            author: "user",
            shell: "zsh",
            location: "unknown",
            program: "git",
            optionNames: ["--short", "-b"],
            argumentCount: 3,
          },
        ],
      });
    } finally {
      harness.cleanup();
    }
  });

  test("entry run in the caller's own folder reports location unknown", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [],
    });
    try {
      harness.setScenario({
        requireSession: true,
        entries: [
          makeFixtureEntry({
            cwd: harness.cwdDir,
          }),
        ],
      });
      const run = harness.runBundle(["recent", "--json"]);
      expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      const envelope = parseEnvelope(run.stdout);
      expect(envelope.data).toEqual({
        schemaVersion: 3,
        entries: [
          {
            time: "2026-12-07T01:02:03.000000000Z",
            exit: 0,
            outcome: "success",
            durationMs: 42,
            author: "user",
            shell: "zsh",
            location: "unknown",
            program: "git",
            optionNames: ["--short", "-b"],
            argumentCount: 3,
          },
        ],
      });
    } finally {
      harness.cleanup();
    }
  });

  test("recent with --limit 3 --after --before --shell returns 3 of 5 entries with exact argv order and entry fields only", () => {
    const fiveEntries = [1, 2, 3, 4, 5].map((index) =>
      makeFixtureEntry({
        id: `0190000000007000800000000000000${String(index)}`,
        timestamp: `2026-12-07T01:02:0${String(index)}.000000000Z`,
        command: `bun test --bail=${String(index)}`,
        exit: index === 2 ? 1 : 0,
        duration_ns: index * 10_000_000,
        shell: "zsh",
        author_kind: "user",
      }),
    );
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: fiveEntries,
    });
    try {
      const run = harness.runBundle([
        "recent",
        "--limit",
        "3",
        "--after",
        "2026-12-01",
        "--before",
        "2026-12-07",
        "--shell",
        "zsh",
        "--json",
      ]);
      expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });

      const logs = harness.readLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0]?.argv).toEqual([
        "search",
        "--style",
        "ndjson",
        "--search-mode",
        "fulltext",
        "--filter-mode",
        "global",
        "--author",
        "$all-user",
        "--limit",
        "3",
        "--include-duplicates",
        "--after",
        "2026-12-01",
        "--before",
        "2026-12-07",
        "--shell",
        "zsh",
      ]);

      const envelope = parseEnvelope(run.stdout);
      expect(envelope.exitCode).toBe(0);
      const data = envelope.data;
      expect(typeof data).toBe("object");
      const entries: unknown =
        typeof data === "object" && data !== null
          ? Reflect.get(data, "entries")
          : null;
      expect(Array.isArray(entries)).toBe(true);
      if (Array.isArray(entries)) {
        expect(entries).toHaveLength(3);
        for (const rawEntry of entries) {
          const entry: unknown = rawEntry;
          expect(typeof entry).toBe("object");
          expect(entry).not.toBeNull();
          if (typeof entry === "object" && entry !== null) {
            expect(Object.keys(entry).sort()).toEqual([...ENTRY_KEYS].sort());
          }
        }
      }
    } finally {
      harness.cleanup();
    }
  });

  test("generated valid option combinations preserve exact argv ordering and --include-duplicates", () => {
    const cases: readonly {
      readonly limit: number;
      readonly after?: string;
      readonly before?: string;
      readonly shell?: string;
    }[] = [
      { limit: 1 },
      { limit: 5, after: "yesterday" },
      { limit: 20, before: "today", shell: "fish" },
      { limit: 50, after: "2026-12-01", before: "2026-12-07", shell: "bash" },
    ];

    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      for (const [index, item] of cases.entries()) {
        const cliArgs = ["recent", "--limit", String(item.limit)];
        const expectedArgv = [
          "search",
          "--style",
          "ndjson",
          "--search-mode",
          "fulltext",
          "--filter-mode",
          "global",
          "--author",
          "$all-user",
          "--limit",
          String(item.limit),
          "--include-duplicates",
        ];
        if (item.after !== undefined) {
          cliArgs.push("--after", item.after);
          expectedArgv.push("--after", item.after);
        }
        if (item.before !== undefined) {
          cliArgs.push("--before", item.before);
          expectedArgv.push("--before", item.before);
        }
        if (item.shell !== undefined) {
          cliArgs.push("--shell", item.shell);
          expectedArgv.push("--shell", item.shell);
        }
        cliArgs.push("--json");

        const run = harness.runBundle(cliArgs);
        expect(run.exitCode).toBe(0);
        const logs = harness.readLogs();
        expect(logs[index]?.argv).toEqual(expectedArgv);
      }
    } finally {
      harness.cleanup();
    }
  });
});

describe("A3: session route and env isolation", () => {
  test("unset ATUIN_SESSION mints a fresh UUID per run and succeeds", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const first = harness.runBundle(["recent", "--json"], {
        envOverrides: { ATUIN_SESSION: undefined },
      });
      const second = harness.runBundle(["recent", "--json"], {
        envOverrides: { ATUIN_SESSION: undefined },
      });
      expect(first.exitCode).toBe(0);
      expect(second.exitCode).toBe(0);

      const logs = harness.readLogs();
      expect(logs).toHaveLength(2);
      const firstSession = logs[0]?.atuinSession ?? "";
      const secondSession = logs[1]?.atuinSession ?? "";
      expect(firstSession).toMatch(UUID_PATTERN);
      expect(secondSession).toMatch(UUID_PATTERN);
      expect(firstSession).not.toBe(secondSession);
    } finally {
      harness.cleanup();
    }
  });

  test("empty ATUIN_SESSION is treated as unset and mints a fresh UUID", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const run = harness.runBundle(["recent", "--json"], {
        envOverrides: { ATUIN_SESSION: "" },
      });
      expect(run.exitCode).toBe(0);
      const logs = harness.readLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0]?.atuinSession ?? "").toMatch(UUID_PATTERN);
    } finally {
      harness.cleanup();
    }
  });

  test("set ATUIN_SESSION reaches fake atuin unchanged", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const existingSession = "01900000-0000-7000-8000-000000000123";
      const run = harness.runBundle(["recent", "--json"], {
        envOverrides: { ATUIN_SESSION: existingSession },
      });
      expect(run.exitCode).toBe(0);
      const logs = harness.readLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0]?.atuinSession).toBe(existingSession);
    } finally {
      harness.cleanup();
    }
  });

  test("ATUIN_QUERY and a planted .env (PATH, ATUIN_SESSION) never reach fake atuin", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const plantedSession = "planted-dotenv-session-value";
      harness.writeDotEnv(
        `PATH=/nonexistent-dotenv-bin\nATUIN_SESSION=${plantedSession}\n`,
      );
      const run = harness.runBundle(["recent", "--json"], {
        envOverrides: {
          ATUIN_SESSION: undefined,
          ATUIN_QUERY: "secret-query-from-env",
        },
      });
      expect(run.exitCode).toBe(0);
      const logs = harness.readLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0]?.hasAtuinQuery).toBe(false);
      expect(logs[0]?.atuinQuery).toBeNull();
      expect(logs[0]?.atuinSession).not.toBe(plantedSession);
      expect(logs[0]?.atuinSession ?? "").toMatch(UUID_PATTERN);
      expect(logs[0]?.path).toBe(harness.closedEnv().PATH);
    } finally {
      harness.cleanup();
    }
  });

  test("planted .env PATH pointing at a decoy atuin is ignored when PATH is absent", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const decoyBin = join(harness.root, "decoy-bin");
      const decoyMarker = join(harness.root, "decoy.marker");
      const decoyAtuin = join(decoyBin, "atuin");
      mkdirSync(decoyBin, { recursive: true });
      writeFileSync(
        decoyAtuin,
        [
          "#!/bin/sh",
          `printf 'decoy\\n' > "${decoyMarker}"`,
          "exit 0",
          "",
        ].join("\n"),
        "utf8",
      );
      chmodSync(decoyAtuin, 0o755);

      const envExecutable = Bun.which("env");
      const envDir = envExecutable !== null ? dirname(envExecutable) : "";
      const decoyPath = envDir !== "" ? `${decoyBin}:${envDir}` : decoyBin;
      harness.writeDotEnv(`PATH=${decoyPath}\n`);
      const run = harness.runBundle(["recent", "--json"], {
        envOverrides: { PATH: undefined },
      });
      expect(existsSync(decoyMarker)).toBe(false);
      expect(harness.hasSpawned()).toBe(false);
      expect(run.exitCode).toBe(3);
      const envelope = parseEnvelope(run.stdout);
      expect(envelope.causeCode).toBe("DOMAIN_ATUIN_HISTORY_ATUIN_NOT_FOUND");
    } finally {
      harness.cleanup();
    }
  });

  test("negative control: omitting --no-env-file refuses before spawning fake atuin", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      harness.writeDotEnv("ATUIN_SESSION=planted-dotenv-session-value\n");
      const run = harness.runBundle(["recent", "--json"], {
        includeNoEnvFile: false,
      });
      expect(run.exitCode).toBe(3);
      expect(harness.hasSpawned()).toBe(false);
      const envelope = parseEnvelope(run.stdout);
      expect(envelope.causeCode).toBe(
        "DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED",
      );
    } finally {
      harness.cleanup();
    }
  });

  test("refuses with atuin-not-found when the resolved atuin path contains =", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const equalsBin = join(harness.root, "bin=equals");
      const equalsMarker = join(harness.root, "equals.marker");
      const equalsAtuin = join(equalsBin, "atuin");
      mkdirSync(equalsBin, { recursive: true });
      writeFileSync(
        equalsAtuin,
        [
          "#!/bin/sh",
          `printf 'equals\\n' > "${equalsMarker}"`,
          "exit 0",
          "",
        ].join("\n"),
        "utf8",
      );
      chmodSync(equalsAtuin, 0o755);

      const envExecutable = Bun.which("env");
      const envDir = envExecutable !== null ? dirname(envExecutable) : "";
      const pathWithEquals =
        envDir !== "" ? `${equalsBin}:${envDir}` : equalsBin;

      const run = harness.runBundle(["recent", "--json"], {
        envOverrides: { PATH: pathWithEquals },
      });
      expect(existsSync(equalsMarker)).toBe(false);
      expect(run.exitCode).toBe(3);
      const envelope = parseEnvelope(run.stdout);
      expect(envelope.causeCode).toBe("DOMAIN_ATUIN_HISTORY_ATUIN_NOT_FOUND");
    } finally {
      harness.cleanup();
    }
  });

  test("createAtuinHistoryCli accepts spec deadlines { atuin, lookup } without generateUuid", () => {
    const runtime = createAtuinHistoryCli({
      env: {},
      cwd: "/workspace/sample",
      execArgv: ["--no-env-file"],
      now: () => new Date("2026-12-07T00:00:00.000Z"),
      pinFile: "/workspace/mise.toml",
      latestReleaseUrl: "https://example.invalid/latest",
      deadlines: { atuin: 10_000, lookup: 5_000 },
    });
    expect(runtime.contract.cli).toBe("atuin-history");
  });
});
