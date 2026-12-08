import { describe, expect, test } from "bun:test";
import {
  createFakeAtuinHarness,
  makeFixtureEntry,
  parseEnvelope,
} from "./support/fake-atuin.ts";

describe("A1: --failed, --author, --offset, and exact argv order", () => {
  test("recent forwards --scope, --author, --offset, --failed, --after, --before, --shell in exact Spec #82 order", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const run = harness.runBundle([
        "recent",
        "--scope",
        "workspace",
        "--author",
        "agent",
        "--limit",
        "15",
        "--offset",
        "2",
        "--failed",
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
        "workspace",
        "--author",
        "$all-agent",
        "--limit",
        "15",
        "--offset",
        "2",
        "--exclude-exit=0",
        "--exclude-exit=-1",
        "--include-duplicates",
        "--after",
        "2026-12-01",
        "--before",
        "2026-12-07",
        "--shell",
        "zsh",
      ]);
    } finally {
      harness.cleanup();
    }
  });

  test("search forwards --scope, --author, --offset, --failed, --after, --before, --shell, and -- query in exact order without --include-duplicates", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const run = harness.runBundle([
        "search",
        "--scope",
        "host",
        "--author",
        "codex-1",
        "--limit",
        "10",
        "--offset",
        "5",
        "--failed",
        "--after",
        "yesterday",
        "--before",
        "today",
        "--shell",
        "bash",
        "--json",
        "--",
        "bun test",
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
        "host",
        "--author",
        "codex-1",
        "--limit",
        "10",
        "--offset",
        "5",
        "--exclude-exit=0",
        "--exclude-exit=-1",
        "--after",
        "yesterday",
        "--before",
        "today",
        "--shell",
        "bash",
        "--",
        "bun test",
      ]);
    } finally {
      harness.cleanup();
    }
  });

  const authorCases = [
    { input: "user", expected: "$all-user" },
    { input: "agent", expected: "$all-agent" },
    { input: "codex-1", expected: "codex-1" },
  ] as const;

  test.each(authorCases)(
    "--author $input maps to $expected on recent and search",
    (item) => {
      const harness = createFakeAtuinHarness({
        requireSession: true,
        entries: [makeFixtureEntry()],
      });
      try {
        const recentRun = harness.runBundle([
          "recent",
          "--author",
          item.input,
          "--json",
        ]);
        expect(recentRun.exitCode).toBe(0);

        const searchRun = harness.runBundle([
          "search",
          "--author",
          item.input,
          "--json",
          "--",
          "git",
        ]);
        expect(searchRun.exitCode).toBe(0);

        const logs = harness.readLogs();
        expect(logs).toHaveLength(2);
        const recentAuthorIndex = logs[0]?.argv.indexOf("--author") ?? -1;
        const searchAuthorIndex = logs[1]?.argv.indexOf("--author") ?? -1;
        expect(logs[0]?.argv[recentAuthorIndex + 1]).toBe(item.expected);
        expect(logs[1]?.argv[searchAuthorIndex + 1]).toBe(item.expected);
      } finally {
        harness.cleanup();
      }
    },
  );

  test("--offset 0 is omitted from argv while --offset 2 is passed", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const zeroRun = harness.runBundle(["recent", "--offset", "0", "--json"]);
      expect(zeroRun.exitCode).toBe(0);

      const twoRun = harness.runBundle(["recent", "--offset", "2", "--json"]);
      expect(twoRun.exitCode).toBe(0);

      const logs = harness.readLogs();
      expect(logs).toHaveLength(2);
      expect(logs[0]?.argv).not.toContain("--offset");
      const offsetIndex = logs[1]?.argv.indexOf("--offset") ?? -1;
      expect(offsetIndex).toBeGreaterThan(-1);
      expect(logs[1]?.argv[offsetIndex + 1]).toBe("2");
    } finally {
      harness.cleanup();
    }
  });
});

describe("A2: --offset, --scope, and --author input guards", () => {
  test("--offset accepts boundary values 0 and 500 on recent and search", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      for (const validOffset of ["0", "500"]) {
        expect(
          harness.runBundle(["recent", "--offset", validOffset, "--json"])
            .exitCode,
        ).toBe(0);
        expect(
          harness.runBundle([
            "search",
            "--offset",
            validOffset,
            "--json",
            "--",
            "git",
          ]).exitCode,
        ).toBe(0);
      }
      expect(harness.readLogs()).toHaveLength(4);
    } finally {
      harness.cleanup();
    }
  });

  test("--offset refuses -1, 501, 1.5, and x without spawning", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const invalidOffsets = [
        {
          value: "-1",
          expectedMessage:
            "The option --offset must be a whole number from 0 to 500.",
        },
        {
          value: "501",
          expectedMessage:
            "The option --offset must be a whole number from 0 to 500.",
        },
        {
          value: "1.5",
          expectedMessage: "The option --offset must be a whole number.",
        },
        {
          value: "x",
          expectedMessage: "The option --offset must be a whole number.",
        },
      ] as const;

      for (const item of invalidOffsets) {
        const recentRun = harness.runBundle([
          "recent",
          `--offset=${item.value}`,
          "--json",
        ]);
        expect(recentRun.exitCode).toBe(2);
        const recentEnvelope = parseEnvelope(recentRun.stdout);
        expect(recentEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
        expect(recentEnvelope.message).toBe(item.expectedMessage);

        const searchRun = harness.runBundle([
          "search",
          `--offset=${item.value}`,
          "--json",
          "--",
          "git",
        ]);
        expect(searchRun.exitCode).toBe(2);
        const searchEnvelope = parseEnvelope(searchRun.stdout);
        expect(searchEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
        expect(searchEnvelope.message).toBe(item.expectedMessage);
      }
      expect(harness.hasSpawned()).toBe(false);
    } finally {
      harness.cleanup();
    }
  });

  test("unknown --scope is refused with USAGE_INVALID_INVOCATION without spawning", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const expectedScopeMessage =
        "The option --scope must be one of: global, host, workspace, directory, session.";
      const recentRun = harness.runBundle([
        "recent",
        "--scope",
        "cluster",
        "--json",
      ]);
      expect(recentRun.exitCode).toBe(2);
      const recentEnvelope = parseEnvelope(recentRun.stdout);
      expect(recentEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
      expect(recentEnvelope.message).toBe(expectedScopeMessage);

      const searchRun = harness.runBundle([
        "search",
        "--scope",
        "cluster",
        "--json",
        "--",
        "git",
      ]);
      expect(searchRun.exitCode).toBe(2);
      const searchEnvelope = parseEnvelope(searchRun.stdout);
      expect(searchEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
      expect(searchEnvelope.message).toBe(expectedScopeMessage);

      expect(harness.hasSpawned()).toBe(false);
    } finally {
      harness.cleanup();
    }
  });

  test("invalid --author values (-x, empty, UPPER, spaces, 1abc, $all-agent) are refused without spawning", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const badAuthors = [
        {
          value: "-x",
          expectedMessage:
            "The option --author must match the pattern ^[a-z][a-z0-9-]*$.",
        },
        {
          value: "",
          expectedMessage:
            "The option --author must be 1 to 256 characters long.",
        },
        {
          value: "UPPER",
          expectedMessage:
            "The option --author must match the pattern ^[a-z][a-z0-9-]*$.",
        },
        {
          value: "two words",
          expectedMessage:
            "The option --author must match the pattern ^[a-z][a-z0-9-]*$.",
        },
        {
          value: "1abc",
          expectedMessage:
            "The option --author must match the pattern ^[a-z][a-z0-9-]*$.",
        },
        {
          value: "$all-agent",
          expectedMessage:
            "The option --author must match the pattern ^[a-z][a-z0-9-]*$.",
        },
      ] as const;

      for (const item of badAuthors) {
        const recentRun = harness.runBundle([
          "recent",
          `--author=${item.value}`,
          "--json",
        ]);
        expect(recentRun.exitCode).toBe(2);
        const recentEnvelope = parseEnvelope(recentRun.stdout);
        expect(recentEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
        expect(recentEnvelope.message).toBe(item.expectedMessage);

        const searchRun = harness.runBundle([
          "search",
          `--author=${item.value}`,
          "--json",
          "--",
          "git",
        ]);
        expect(searchRun.exitCode).toBe(2);
        const searchEnvelope = parseEnvelope(searchRun.stdout);
        expect(searchEnvelope.causeCode).toBe("USAGE_INVALID_INVOCATION");
        expect(searchEnvelope.message).toBe(item.expectedMessage);
      }

      expect(harness.hasSpawned()).toBe(false);
    } finally {
      harness.cleanup();
    }
  });
});

describe("A4/session: real-process --scope session refusal and positive control", () => {
  test("--scope session without ATUIN_SESSION refuses on both recent and search without spawning", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      for (const sessionValue of [undefined, ""]) {
        const recentRun = harness.runBundle(
          ["recent", "--scope", "session", "--json"],
          { envOverrides: { ATUIN_SESSION: sessionValue } },
        );
        expect(recentRun.exitCode).toBe(3);
        const recentEnvelope = parseEnvelope(recentRun.stdout);
        expect(recentEnvelope.causeCode).toBe(
          "DOMAIN_ATUIN_HISTORY_SESSION_REQUIRED",
        );

        const searchRun = harness.runBundle(
          ["search", "--scope", "session", "--json", "--", "git"],
          { envOverrides: { ATUIN_SESSION: sessionValue } },
        );
        expect(searchRun.exitCode).toBe(3);
        const searchEnvelope = parseEnvelope(searchRun.stdout);
        expect(searchEnvelope.causeCode).toBe(
          "DOMAIN_ATUIN_HISTORY_SESSION_REQUIRED",
        );
      }
      expect(harness.hasSpawned()).toBe(false);
    } finally {
      harness.cleanup();
    }
  });

  test("positive control: --scope session with ATUIN_SESSION spawns on both recent and search", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const sessionId = "01900000-0000-7000-8000-000000000777";
      const recentRun = harness.runBundle(
        ["recent", "--scope", "session", "--json"],
        { envOverrides: { ATUIN_SESSION: sessionId } },
      );
      expect(recentRun.exitCode).toBe(0);

      const searchRun = harness.runBundle(
        ["search", "--scope", "session", "--json", "--", "git"],
        { envOverrides: { ATUIN_SESSION: sessionId } },
      );
      expect(searchRun.exitCode).toBe(0);

      const logs = harness.readLogs();
      expect(logs).toHaveLength(2);
      expect(logs[0]?.atuinSession).toBe(sessionId);
      expect(logs[1]?.atuinSession).toBe(sessionId);
    } finally {
      harness.cleanup();
    }
  });
});
