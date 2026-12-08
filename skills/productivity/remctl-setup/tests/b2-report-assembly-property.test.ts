import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { ProgramResult } from "agent-cli-kernel";
import type { ProgramDetails } from "agent-cli-kernel/addons/programs";
import { testFolder } from "@repo/test-support";
import {
  classifyAgentReportRun,
  parseAgentReport,
} from "../src/agent-report/rules.ts";
import { assembleFindings } from "../src/doctor/rules.ts";
import {
  fakeRemctlScript,
  readFixture,
  runDoctorInProcess,
  writeExecutable,
} from "./support/fake-remctl.ts";

function makeProgramResult(
  overrides: Partial<ProgramResult> = {},
): ProgramResult {
  return {
    stdout: readFixture("agent-report-ok.json"),
    stderr: "",
    exitCode: 0,
    terminationConfirmed: true,
    outputTruncated: false,
    ...overrides,
  };
}

function makeProgramDetails(
  overrides: Partial<ProgramDetails> = {},
): ProgramDetails {
  return {
    pid: 4242,
    timedOut: false,
    signal: null,
    stdoutTruncated: false,
    stderrTruncated: false,
    attempts: [],
    groupEmpty: true,
    ...overrides,
  };
}

describe("B2: classifier rows, report rows, path cleaning, and worst status", () => {
  test("classifier table covers timeout, signal, unconfirmed termination, stdout truncation, stderr truncation, exit 1, exit 2, and missing details", () => {
    const okJson = readFixture("agent-report-ok.json");
    const rows: readonly {
      readonly label: string;
      readonly result: ProgramResult;
      readonly details: ProgramDetails | undefined;
      readonly expectedKind: "parsed" | "failed";
      readonly expectedCause?: string;
    }[] = [
      {
        label: "timeout",
        result: makeProgramResult({ stdout: "", exitCode: null }),
        details: makeProgramDetails({ timedOut: true }),
        expectedKind: "failed",
        expectedCause: "doctor-timeout",
      },
      {
        label: "signal",
        result: makeProgramResult({ stdout: "", exitCode: null }),
        details: makeProgramDetails({ signal: "SIGKILL" }),
        expectedKind: "failed",
        expectedCause: "doctor-signal",
      },
      {
        label: "unconfirmed termination",
        result: makeProgramResult({ terminationConfirmed: false }),
        details: makeProgramDetails({ groupEmpty: false }),
        expectedKind: "failed",
        expectedCause: "doctor-unconfirmed",
      },
      {
        label: "stdout truncated",
        result: makeProgramResult({ outputTruncated: true }),
        details: makeProgramDetails({ stdoutTruncated: true }),
        expectedKind: "failed",
        expectedCause: "report-truncated",
      },
      {
        label: "stderr over 1 MiB with valid stdout report is parsed",
        result: makeProgramResult({
          stdout: okJson,
          stderr: "x".repeat(64),
          outputTruncated: true,
        }),
        details: makeProgramDetails({
          stdoutTruncated: false,
          stderrTruncated: true,
        }),
        expectedKind: "parsed",
      },
      {
        label: "exit 1 with valid report is parsed",
        result: makeProgramResult({ stdout: okJson, exitCode: 1 }),
        details: makeProgramDetails(),
        expectedKind: "parsed",
      },
      {
        label: "exit 2 fails with doctor-exit-2",
        result: makeProgramResult({ stdout: okJson, exitCode: 2 }),
        details: makeProgramDetails(),
        expectedKind: "failed",
        expectedCause: "doctor-exit-2",
      },
      {
        label: "missing details record fails with check-crashed",
        result: makeProgramResult(),
        details: undefined,
        expectedKind: "failed",
        expectedCause: "check-crashed",
      },
    ];

    for (const row of rows) {
      const outcome = classifyAgentReportRun(row.result, row.details);
      expect({ label: row.label, kind: outcome.kind }).toEqual({
        label: row.label,
        kind: row.expectedKind,
      });
      if (outcome.kind === "failed") {
        expect({ label: row.label, cause: outcome.cause }).toEqual({
          label: row.label,
          cause: row.expectedCause ?? "",
        });
        expect(outcome.repair.length).toBeGreaterThan(0);
      }
    }
  });

  test("fake slower than deadlines.version but within deadlines.doctor is parsed", async () => {
    const home = testFolder("skills-remctl-t1-deadline-");
    try {
      const logFile = join(home, "slow.log");
      writeExecutable(
        join(home, "bin", "remctl"),
        fakeRemctlScript({
          logFile,
          doctorDelayMs: 650,
          doctorExitCode: 1,
          doctorStderrBytes: 1_100_000,
        }),
      );
      const res = await runDoctorInProcess({
        env: { HOME: home, PATH: "" },
        execArgv: ["--no-env-file"],
        deadlines: {
          version: 500,
          doctor: 2_500,
          lookup: 500,
          shutdown: 500,
        },
      });
      expect(res.exitCode).toBe(0);
      expect(res.data).toMatchObject({
        worst: "warn",
        checks: [
          { check: "installed", status: "ok", cause: null, repair: null },
          { check: "identity", status: "ok", cause: null, repair: null },
          {
            check: "version",
            status: "warn",
            cause: "latest-unknown",
            repair: "Rerun doctor when online.",
          },
          { check: "ready", status: "ok", cause: null, repair: null },
        ],
      });

      const directFake = join(home, "bin", "remctl-stderr-check");
      writeExecutable(
        directFake,
        fakeRemctlScript({
          logFile,
          doctorExitCode: 1,
          doctorStderrBytes: 1_100_000,
        }),
      );
      const directRun = Bun.spawnSync(
        [directFake, "doctor", "--for-agent", "--json"],
        { stdout: "pipe", stderr: "pipe", timeout: 15_000 },
      );
      expect(directRun.exitCode).toBe(1);
      expect(directRun.stderr.byteLength).toBe(1_100_000);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("parseAgentReport refuses malformed JSON, array, missing access, and missing capabilityHost, and ignores access.direct", () => {
    const invalidInputs = [
      "{not json",
      "[]",
      JSON.stringify({ capabilityHost: { fullReady: true }, checks: [] }),
      JSON.stringify({
        access: { effective: { ready: true } },
        checks: [],
      }),
      JSON.stringify({
        access: { effective: { ready: true } },
        capabilityHost: { fullReady: true },
      }),
    ];
    for (const raw of invalidInputs) {
      expect(parseAgentReport(raw)).toEqual({
        ok: false,
        cause: "report-unparseable",
      });
    }

    const okParsed = parseAgentReport(readFixture("agent-report-ok.json"));
    expect(okParsed.ok).toBe(true);
    if (!okParsed.ok) return;
    expect(okParsed.report.ready).toBe(true);
    expect(okParsed.report.fullReady).toBe(true);
    expect(okParsed.report.hostTeamId).toBe(
      readFixture("signer-team-id.txt").trim(),
    );
    expect(okParsed.report.checks.map((item) => item.name)).toEqual([
      "platform",
      "python",
      "store_dir",
      "database",
      "cli",
      "bridge",
      "eventkit",
      "automation",
      "contacts",
      "private_helper",
      "permissions_helper",
      "config_dir",
      "completion",
      "completion_fpath",
      "mcp_clients",
      "capability_host",
      "effective_access",
    ]);
    expect(okParsed.report.checks.every((item) => item.status === "ok")).toBe(
      true,
    );
  });

  test("report assembly covers ready/fullReady, warn/warning/unknown, null fix, path cleaning, secret detail suppression, duplicate phrase, and effective_access skip", () => {
    const secretFolder = "planted-secret-folder-9f8e";
    const detailSecret = "planted-secret-detail-7a6b";
    const absPath = ["", "opt", secretFolder, ".mcp.json"].join("/");
    const tildePath = `~/${secretFolder}/.mcp.json`;

    const parsed = parseAgentReport(
      JSON.stringify({
        access: { direct: { ready: false }, effective: { ready: false } },
        capabilityHost: { fullReady: true },
        checks: [
          {
            name: "effective_access",
            status: "fail",
            detail: detailSecret,
            fix: "Should be skipped because ready already fails",
          },
          {
            name: "automation",
            status: "warn",
            detail: detailSecret,
            fix: `Check ${tildePath} and ${absPath}`,
          },
          {
            name: "reminders",
            status: "warning",
            detail: detailSecret,
            fix: null,
          },
          {
            name: "custom_unknown",
            status: "degraded",
            detail: detailSecret,
            fix: "Inspect custom_unknown",
          },
        ],
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const findings = assembleFindings({
      installed: { kind: "found", path: "/bin/remctl" },
      identity: { kind: "ok", version: "2.8.0" },
      latestRelease: { kind: "ok", version: "2.8.0" },
      agentReport: { kind: "parsed", report: parsed.report },
    });

    const serialized = JSON.stringify(findings);
    expect(serialized).not.toContain(secretFolder);
    expect(serialized).not.toContain(detailSecret);
    expect(
      findings.find((item) => item.check === "remctl:effective_access"),
    ).toBeUndefined();
    expect(findings).toEqual([
      { check: "installed", status: "ok", cause: null, repair: null },
      { check: "identity", status: "ok", cause: null, repair: null },
      { check: "version", status: "ok", cause: null, repair: null },
      {
        check: "ready",
        status: "fail",
        cause: "not-ready",
        repair:
          "Run `remctl onboard --json --no-mcp`, then complete the attended steps it reports.",
      },
      {
        check: "remctl:automation",
        status: "warn",
        cause: "automation",
        repair: "Check .mcp.json and .mcp.json",
      },
      {
        check: "remctl:reminders",
        status: "warn",
        cause: "reminders",
        repair: "Run `remctl doctor --for-agent` by hand.",
      },
      {
        check: "remctl:custom_unknown",
        status: "fail",
        cause: "custom_unknown",
        repair: "Inspect custom_unknown",
      },
    ]);

    const fullReadyFalse = assembleFindings({
      installed: { kind: "found", path: "/bin/remctl" },
      identity: { kind: "ok", version: "2.8.0" },
      latestRelease: { kind: "ok", version: "2.8.0" },
      agentReport: {
        kind: "parsed",
        report: {
          ready: true,
          fullReady: false,
          hostTeamId: null,
          checks: [],
        },
      },
    });
    expect(fullReadyFalse.find((item) => item.check === "ready")).toMatchObject(
      {
        status: "fail",
        cause: "not-ready",
      },
    );

    const effectiveAccessWhenReady = assembleFindings({
      installed: { kind: "found", path: "/bin/remctl" },
      identity: { kind: "ok", version: "2.8.0" },
      latestRelease: { kind: "ok", version: "2.8.0" },
      agentReport: {
        kind: "parsed",
        report: {
          ready: true,
          fullReady: true,
          hostTeamId: null,
          checks: [
            {
              name: "effective_access",
              status: "warn",
              detail: "some detail",
              fix: "Check effective access",
            },
          ],
        },
      },
    });
    expect(effectiveAccessWhenReady).toContainEqual({
      check: "remctl:effective_access",
      status: "warn",
      cause: "effective_access",
      repair: "Check effective access",
    });

    const directReadyEffectiveFalse = parseAgentReport(
      JSON.stringify({
        access: { direct: { ready: true }, effective: { ready: false } },
        capabilityHost: { fullReady: true },
        checks: [],
      }),
    );
    expect(directReadyEffectiveFalse.ok).toBe(true);
    if (directReadyEffectiveFalse.ok) {
      const directFindings = assembleFindings({
        installed: { kind: "found", path: "/bin/remctl" },
        identity: { kind: "ok", version: "2.8.0" },
        latestRelease: { kind: "ok", version: "2.8.0" },
        agentReport: {
          kind: "parsed",
          report: directReadyEffectiveFalse.report,
        },
      });
      expect(
        directFindings.find((item) => item.check === "ready"),
      ).toMatchObject({
        status: "fail",
        cause: "not-ready",
      });
    }

    const duplicateParsed = parseAgentReport(
      readFixture("agent-report-duplicate.json"),
    );
    expect(duplicateParsed.ok).toBe(true);
    if (!duplicateParsed.ok) return;
    const duplicateFindings = assembleFindings({
      installed: { kind: "found", path: "/bin/remctl" },
      identity: { kind: "ok", version: "2.8.0" },
      latestRelease: { kind: "ok", version: "2.8.0" },
      agentReport: { kind: "parsed", report: duplicateParsed.report },
    });
    expect(duplicateFindings).toEqual([
      { check: "installed", status: "ok", cause: null, repair: null },
      { check: "identity", status: "ok", cause: null, repair: null },
      { check: "version", status: "ok", cause: null, repair: null },
      { check: "ready", status: "ok", cause: null, repair: null },
      {
        check: "remctl:mcp_clients",
        status: "warn",
        cause: "mcp-duplicate",
        repair: "remctl mcp remove --client claude-code",
      },
    ]);
    expect(JSON.stringify(duplicateFindings)).not.toContain(
      readFixture("duplicate-phrase.txt").trim(),
    );
  });
});
