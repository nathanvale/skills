import { describe, expect, test } from "bun:test";
import {
  createFakeAtuinHarness,
  makeFixtureEntry,
  parseEnvelope,
} from "./support/fake-atuin.ts";

describe("A2: search and base input guards", () => {
  test("search -- deploy omits --include-duplicates and ends argv with -- deploy", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [
        makeFixtureEntry({
          timestamp: "2026-12-07T03:00:00.000000000Z",
          command: "deploy --env=staging --dry-run",
          exit: 0,
          duration_ns: 25_000_000,
          shell: "zsh",
          author_kind: "user",
        }),
      ],
    });
    try {
      const run = harness.runBundle(["search", "--json", "--", "deploy"]);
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
        "20",
        "--",
        "deploy",
      ]);
      expect(logs[0]?.argv).not.toContain("--include-duplicates");

      const envelope = parseEnvelope(run.stdout);
      expect(envelope.commandIdentity).toBe("atuin-history.search");
      expect(envelope.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(envelope.data).toEqual({
        schemaVersion: 3,
        entries: [
          {
            time: "2026-12-07T03:00:00.000000000Z",
            exit: 0,
            outcome: "success",
            durationMs: 25,
            author: "user",
            shell: "zsh",
            location: "elsewhere",
            program: "deploy",
            optionNames: ["--env", "--dry-run"],
            argumentCount: 2,
          },
        ],
      });
    } finally {
      harness.cleanup();
    }
  });

  test("search with --limit, --after, --before, and --shell preserves exact argv order without --include-duplicates", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const run = harness.runBundle([
        "search",
        "--limit",
        "10",
        "--after",
        "2026-12-01",
        "--before",
        "2026-12-07",
        "--shell",
        "fish",
        "--json",
        "--",
        "git status",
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
        "10",
        "--after",
        "2026-12-01",
        "--before",
        "2026-12-07",
        "--shell",
        "fish",
        "--",
        "git status",
      ]);
    } finally {
      harness.cleanup();
    }
  });

  test("search accepts a hyphen-led query after -- without treating it as an option", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const run = harness.runBundle(["search", "--json", "--", "--verbose"]);
      expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      const logs = harness.readLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0]?.argv.slice(-2)).toEqual(["--", "--verbose"]);
    } finally {
      harness.cleanup();
    }
  });

  test("search refuses missing or empty query before spawning atuin", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const cases = [
        {
          args: ["search", "--json"],
          expectedMessage: "The required argument query is missing.",
        },
        {
          args: ["search", "--json", "--"],
          expectedMessage: "The required argument query is missing.",
        },
        {
          args: ["search", "--json", "--", ""],
          expectedMessage:
            "The argument query must be 1 to 512 characters long.",
        },
      ] as const;

      for (const item of cases) {
        const run = harness.runBundle([...item.args]);
        expect(run.exitCode).toBe(2);
        const envelope = parseEnvelope(run.stdout);
        expect(envelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
        expect(envelope.message).toBe(item.expectedMessage);
      }
      expect(harness.hasSpawned()).toBe(false);
    } finally {
      harness.cleanup();
    }
  });

  test("recent refuses any query with or without -- before spawning atuin", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const cases = [
        ["recent", "--json", "deploy"],
        ["recent", "--json", "--", "deploy"],
      ] as const;

      for (const args of cases) {
        const run = harness.runBundle([...args]);
        expect(run.exitCode).toBe(2);
        const envelope = parseEnvelope(run.stdout);
        expect(envelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
        expect(envelope.message).toBe(
          "The invocation has more arguments than this command accepts.",
        );
      }
      expect(harness.hasSpawned()).toBe(false);
    } finally {
      harness.cleanup();
    }
  });

  test("--limit accepts boundaries 1 and 50 and refuses 0, 51, and non-integer x alone", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      for (const validLimit of ["1", "50"]) {
        const recentRun = harness.runBundle([
          "recent",
          "--limit",
          validLimit,
          "--json",
        ]);
        expect(recentRun.exitCode).toBe(0);

        const searchRun = harness.runBundle([
          "search",
          "--limit",
          validLimit,
          "--json",
          "--",
          "deploy",
        ]);
        expect(searchRun.exitCode).toBe(0);
      }

      const logsBeforeRefusals = harness.readLogs().length;
      const invalidLimits = [
        {
          value: "0",
          expectedMessage:
            "The option --limit must be a whole number from 1 to 50.",
        },
        {
          value: "51",
          expectedMessage:
            "The option --limit must be a whole number from 1 to 50.",
        },
        {
          value: "x",
          expectedMessage: "The option --limit must be a whole number.",
        },
        {
          value: "-1",
          expectedMessage:
            "The option --limit must be a whole number from 1 to 50.",
        },
        {
          value: "1.5",
          expectedMessage: "The option --limit must be a whole number.",
        },
      ] as const;

      for (const item of invalidLimits) {
        const recentRun = harness.runBundle([
          "recent",
          "--limit",
          item.value,
          "--json",
        ]);
        expect(recentRun.exitCode).toBe(2);
        const recentEnvelope = parseEnvelope(recentRun.stdout);
        expect(recentEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
        expect(recentEnvelope.message).toBe(item.expectedMessage);

        const searchRun = harness.runBundle([
          "search",
          "--limit",
          item.value,
          "--json",
          "--",
          "deploy",
        ]);
        expect(searchRun.exitCode).toBe(2);
        const searchEnvelope = parseEnvelope(searchRun.stdout);
        expect(searchEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
        expect(searchEnvelope.message).toBe(item.expectedMessage);
      }
      expect(harness.readLogs()).toHaveLength(logsBeforeRefusals);
    } finally {
      harness.cleanup();
    }
  });

  test("each of --after, --before, and --shell refuses empty or hyphen-led values alone", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const options = ["--after", "--before", "--shell"] as const;
      const badValues = ["", "-", "-x", "--delete", "--limit=1"] as const;

      for (const option of options) {
        for (const badValue of badValues) {
          const expectedMessage =
            badValue.length === 0
              ? `The option ${option} must be 1 to 256 characters long.`
              : `The option ${option} must match the pattern ^[^-].*.`;

          const recentEq = harness.runBundle([
            "recent",
            `${option}=${badValue}`,
            "--json",
          ]);
          expect(recentEq.exitCode).toBe(2);
          const recentEqEnvelope = parseEnvelope(recentEq.stdout);
          expect(recentEqEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
          expect(recentEqEnvelope.message).toBe(expectedMessage);

          const searchEq = harness.runBundle([
            "search",
            `${option}=${badValue}`,
            "--json",
            "--",
            "deploy",
          ]);
          expect(searchEq.exitCode).toBe(2);
          const searchEqEnvelope = parseEnvelope(searchEq.stdout);
          expect(searchEqEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
          expect(searchEqEnvelope.message).toBe(expectedMessage);
        }
      }

      const recentSpaced = harness.runBundle([
        "recent",
        "--after",
        "-x",
        "--json",
      ]);
      expect(recentSpaced.exitCode).toBe(2);
      const recentSpacedEnvelope = parseEnvelope(recentSpaced.stdout);
      expect(recentSpacedEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
      expect(recentSpacedEnvelope.message).toBe(
        "The option --after must match the pattern ^[^-].*.",
      );

      const searchSpaced = harness.runBundle([
        "search",
        "--after",
        "-x",
        "--json",
        "--",
        "deploy",
      ]);
      expect(searchSpaced.exitCode).toBe(2);
      const searchSpacedEnvelope = parseEnvelope(searchSpaced.stdout);
      expect(searchSpacedEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
      expect(searchSpacedEnvelope.message).toBe(
        "The option --after must match the pattern ^[^-].*.",
      );

      expect(harness.hasSpawned()).toBe(false);
    } finally {
      harness.cleanup();
    }
  });

  test("generated valid option combinations pass on search without --include-duplicates", () => {
    const cases: readonly {
      readonly limit: number;
      readonly after?: string;
      readonly before?: string;
      readonly shell?: string;
      readonly query: string;
    }[] = [
      { limit: 1, query: "bun" },
      { limit: 15, after: "yesterday", query: "git" },
      { limit: 25, before: "today", shell: "bash", query: "cargo" },
      {
        limit: 50,
        after: "2026-12-01",
        before: "2026-12-07",
        shell: "zsh",
        query: "deploy",
      },
    ];

    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      for (const [index, item] of cases.entries()) {
        const cliArgs = ["search", "--limit", String(item.limit)];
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
        cliArgs.push("--json", "--", item.query);
        expectedArgv.push("--", item.query);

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
