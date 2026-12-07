import { describe, expect, test } from "bun:test";
import {
  command,
  commonCauses,
  contractFor,
  runInProcess,
} from "agent-cli-kernel";
import type { ProgramsCapability } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { createAtuinHistoryCli } from "../src/cli.ts";
import { readHistory } from "../src/history/read.ts";
import type { ReadHistoryOutcome } from "../src/history/read.ts";
import { classifyAtuinOutput } from "../src/history/rules.ts";
import {
  createFakeAtuinHarness,
  makeFixtureEntry,
  parseEnvelope,
} from "./support/fake-atuin.ts";

async function runReadHistoryWithPrograms(
  env: Readonly<Record<string, string | undefined>>,
  scope: "global" | "session",
): Promise<ReadHistoryOutcome> {
  let captured: ReadHistoryOutcome | null = null;
  const probe = command({
    identity: "probe.read",
    route: ["probe"],
    summary: "Run readHistory through the real programs add-on.",
    input: {
      arguments: [],
      options: [],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: { programs: true },
    run: async (_input, context) => {
      captured = await readHistory(
        { kind: "recent", limit: 5, scope },
        {
          programs: context.programs,
          boundary: probeContract.boundary,
          env,
          execArgv: ["--no-env-file"],
          deadlines: { atuin: 1_000 },
        },
      );
      return context.result(
        {
          commandIdentity: "probe.read",
          causeCode: "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses,
        },
        {
          message: "ok",
          data: null,
          effects: {
            completed: [],
            remaining: [],
            uncertain: [],
            inventoryComplete: true,
          },
        },
      );
    },
  });
  const probeContract = contractFor({
    cli: "probe",
    commands: [probe],
    causes: commonCauses,
    installedAddons: ["programs"],
  });
  await runInProcess(probeContract, {
    addons: { programs: programsAddon() },
  })(["probe", "--json"]);
  if (captured === null) {
    throw new Error("Expected readHistory outcome to be captured.");
  }
  return captured;
}

describe("A4: session scope refusal, exit classifier, and malformed NDJSON", () => {
  test("scope session without ATUIN_SESSION refuses without spawning while a spawning run writes the marker", async () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [makeFixtureEntry()],
    });
    try {
      const unsetOutcome = await runReadHistoryWithPrograms(
        harness.closedEnv({ ATUIN_SESSION: undefined }),
        "session",
      );
      expect(unsetOutcome).toEqual({ ok: false, kind: "session-required" });
      expect(harness.hasSpawned()).toBe(false);

      const emptyOutcome = await runReadHistoryWithPrograms(
        harness.closedEnv({ ATUIN_SESSION: "" }),
        "session",
      );
      expect(emptyOutcome).toEqual({ ok: false, kind: "session-required" });
      expect(harness.hasSpawned()).toBe(false);

      const allowedOutcome = await runReadHistoryWithPrograms(
        harness.closedEnv({
          ATUIN_SESSION: "01900000-0000-7000-8000-000000000777",
        }),
        "session",
      );
      expect(allowedOutcome.ok).toBe(true);
      expect(harness.hasSpawned()).toBe(true);
    } finally {
      harness.cleanup();
    }
  });

  test("timeout refuses with DOMAIN_ATUIN_HISTORY_TIMEOUT when fake sleeps past 200 ms", async () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      sleepMs: 1_500,
      entries: [makeFixtureEntry()],
    });
    try {
      const runtime = createAtuinHistoryCli({
        env: harness.closedEnv(),
        cwd: harness.cwdDir,
        execArgv: ["--no-env-file"],
        now: () => new Date("2026-12-07T00:00:00.000Z"),
        pinFile: "/workspace/mise.toml",
        latestReleaseUrl: "https://example.invalid/latest",
        deadlines: { atuin: 200, lookup: 5_000 },
      });
      const ran = await runInProcess(
        runtime.contract,
        runtime.setup,
      )(["recent", "--json"]);
      expect(ran.kind).toBe("envelope");
      if (ran.kind !== "envelope") {
        throw new Error(`Expected envelope result, got ${ran.kind}`);
      }
      expect(ran.exitCode).toBe(3);
      expect(ran.envelope.result.causeCode).toBe(
        "DOMAIN_ATUIN_HISTORY_TIMEOUT",
      );
      expect(ran.envelope.result.data).toBeNull();
    } finally {
      harness.cleanup();
    }
  });

  test("signal termination refuses with DOMAIN_ATUIN_HISTORY_SIGNAL and names the signal", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      killSignal: "SIGTERM",
    });
    try {
      const run = harness.runBundle(["recent", "--json"]);
      expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
        exitCode: 3,
        stderr: "",
      });
      const envelope = parseEnvelope(run.stdout);
      expect(envelope.causeCode).toBe("DOMAIN_ATUIN_HISTORY_SIGNAL");
      expect(envelope.message).toContain("SIGTERM");
      expect(envelope.data).toBeNull();
    } finally {
      harness.cleanup();
    }
  });

  test("output exceeding 1 MiB refuses with DOMAIN_ATUIN_HISTORY_OUTPUT_TRUNCATED", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      stdoutRepeatBytes: 1_100_000,
      exitCode: 0,
    });
    try {
      const run = harness.runBundle(["recent", "--json"]);
      expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
        exitCode: 3,
        stderr: "",
      });
      const envelope = parseEnvelope(run.stdout);
      expect(envelope.causeCode).toBe("DOMAIN_ATUIN_HISTORY_OUTPUT_TRUNCATED");
      expect(envelope.data).toBeNull();
    } finally {
      harness.cleanup();
    }
  });

  test("exit 1 with both stdout and stderr empty returns empty entries with exit 0", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      stdout: "",
      stderr: "",
      exitCode: 1,
    });
    try {
      const run = harness.runBundle(["search", "--json", "--", "no-match-key"]);
      expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      const envelope = parseEnvelope(run.stdout);
      expect(envelope.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(envelope.data).toEqual({
        schemaVersion: 3,
        entries: [],
      });
    } finally {
      harness.cleanup();
    }
  });

  test("exit 1 with stderr only, exit 1 with stdout only, and exit 2 refuse with search-failed and code", () => {
    const cases = [
      {
        label: "exit 1 with stderr only",
        stdout: "",
        stderr: "some atuin error\n",
        exitCode: 1,
      },
      {
        label: "exit 1 with stdout only",
        stdout: "unexpected stdout\n",
        stderr: "",
        exitCode: 1,
      },
      {
        label: "exit 2",
        stdout: "",
        stderr: "",
        exitCode: 2,
      },
    ] as const;

    const harness = createFakeAtuinHarness({ requireSession: true });
    try {
      for (const item of cases) {
        harness.setScenario({
          requireSession: true,
          stdout: item.stdout,
          stderr: item.stderr,
          exitCode: item.exitCode,
        });
        const run = harness.runBundle(["recent", "--json"]);
        expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
          exitCode: 3,
          stderr: "",
        });
        const envelope = parseEnvelope(run.stdout);
        expect(envelope.causeCode).toBe("DOMAIN_ATUIN_HISTORY_SEARCH_FAILED");
        expect(envelope.message).toContain(String(item.exitCode));
        expect(envelope.data).toBeNull();
      }
    } finally {
      harness.cleanup();
    }
  });

  test("malformed ndjson replies refuse with DOMAIN_ATUIN_HISTORY_MALFORMED_OUTPUT", () => {
    const validRow = JSON.stringify(makeFixtureEntry());
    const cases = [
      { label: "unterminated line", stdout: validRow },
      { label: "non-JSON", stdout: "not valid json\n" },
      { label: "JSON array", stdout: "[1, 2, 3]\n" },
      { label: "JSON null", stdout: "null\n" },
      { label: "JSON string", stdout: '"hello"\n' },
      {
        label: "missing command",
        stdout: `${JSON.stringify({ timestamp: "2026-12-07T00:00:00Z", exit: 0 })}\n`,
      },
      {
        label: "missing timestamp",
        stdout: `${JSON.stringify({ command: "git status", exit: 0 })}\n`,
      },
      {
        label: "non-string command",
        stdout: `${JSON.stringify({ timestamp: "2026-12-07T00:00:00Z", command: 123 })}\n`,
      },
      {
        label: "blank line between rows",
        stdout: `${validRow}\n\n`,
      },
    ] as const;

    const harness = createFakeAtuinHarness({ requireSession: true });
    try {
      for (const item of cases) {
        harness.setScenario({
          requireSession: true,
          stdout: item.stdout,
          stderr: "",
          exitCode: 0,
        });
        const run = harness.runBundle(["recent", "--json"]);
        expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({
          exitCode: 3,
          stderr: "",
        });
        const envelope = parseEnvelope(run.stdout);
        expect(envelope.causeCode).toBe(
          "DOMAIN_ATUIN_HISTORY_MALFORMED_OUTPUT",
        );
        expect(envelope.data).toBeNull();
      }
    } finally {
      harness.cleanup();
    }
  });

  test("classifier enforces strict precedence order across simultaneous failure signals", () => {
    expect(
      classifyAtuinOutput({
        exitCode: null,
        terminationConfirmed: false,
        stdout: "",
        stderr: "",
        timedOut: true,
        signal: "SIGKILL",
        outputTruncated: true,
      }),
    ).toEqual({ ok: false, kind: "timeout" });

    expect(
      classifyAtuinOutput({
        exitCode: null,
        terminationConfirmed: false,
        stdout: "",
        stderr: "",
        timedOut: false,
        signal: "SIGTERM",
        outputTruncated: true,
      }),
    ).toEqual({ ok: false, kind: "signal", signal: "SIGTERM" });

    expect(
      classifyAtuinOutput({
        exitCode: 0,
        terminationConfirmed: false,
        stdout: "",
        stderr: "",
        timedOut: false,
        signal: null,
        outputTruncated: true,
      }),
    ).toEqual({ ok: false, kind: "unconfirmed" });

    expect(
      classifyAtuinOutput({
        exitCode: 0,
        terminationConfirmed: true,
        stdout: "",
        stderr: "",
        timedOut: false,
        signal: null,
        outputTruncated: true,
      }),
    ).toEqual({ ok: false, kind: "output-truncated" });
  });

  test("readHistory honors result.outputTruncated even when programDetails is absent", async () => {
    const harness = createFakeAtuinHarness({ requireSession: true });
    try {
      const stubPrograms: ProgramsCapability = {
        inspect: () =>
          Promise.resolve({
            exitCode: 0,
            terminationConfirmed: true,
            stdout: "",
            stderr: "",
            outputTruncated: true,
          }),
        run: () => Promise.reject(new Error("Unexpected programs.run call")),
      };
      const runtime = createAtuinHistoryCli({
        env: harness.closedEnv(),
        cwd: harness.cwdDir,
        execArgv: ["--no-env-file"],
        now: () => new Date("2026-12-07T00:00:00.000Z"),
        pinFile: "/workspace/mise.toml",
        latestReleaseUrl: "https://example.invalid/latest",
        deadlines: { atuin: 1_000, lookup: 5_000 },
      });
      const outcome = await readHistory(
        { kind: "recent", limit: 5 },
        {
          programs: stubPrograms,
          boundary: runtime.contract.boundary,
          env: harness.closedEnv(),
          execArgv: ["--no-env-file"],
          deadlines: { atuin: 1_000 },
        },
      );
      expect(outcome).toEqual({ ok: false, kind: "output-truncated" });
    } finally {
      harness.cleanup();
    }
  });
});
