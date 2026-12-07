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
import type { DoctorFinding, DoctorStatus } from "../src/doctor/finding.ts";
import { worstStatus } from "../src/doctor/finding.ts";
import { assembleFindings, cleanPathsInText } from "../src/doctor/rules.ts";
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
        worst: "ok",
        checks: [
          { check: "installed", status: "ok", cause: null, repair: null },
          { check: "identity", status: "ok", cause: null, repair: null },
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
    expect(okParsed).toEqual({
      ok: true,
      report: {
        ready: true,
        fullReady: true,
        hostTeamId: readFixture("signer-team-id.txt").trim(),
        checks: [
          {
            name: "capability_host",
            status: "ok",
            detail: "Capability Host is ready",
            fix: null,
          },
          {
            name: "effective_access",
            status: "ok",
            detail: "route=capability-host; ready=yes",
            fix: null,
          },
          {
            name: "mcp_clients",
            status: "ok",
            detail: "MCP server connected to Claude Code (plugin)",
            fix: null,
          },
        ],
      },
    });
  });

  test("report assembly covers ready/fullReady, warn/warning/unknown, null fix, path cleaning, secret detail suppression, duplicate phrase, and effective_access skip", () => {
    const secretFolder = "planted-secret-folder-9f8e";
    const detailSecret = "planted-secret-detail-7a6b";
    const absPath = ["", "opt", secretFolder, ".mcp.json"].join("/");
    const tildePath = `~/${secretFolder}/.mcp.json`;

    expect(cleanPathsInText(`Edit ${tildePath} and ${absPath}.`)).toBe(
      "Edit .mcp.json and .mcp.json.",
    );
    expect(
      cleanPathsInText(
        "Clone viticci/remctl, run ./install.sh, see https://github.com/viticci/remctl and ~alice/secret/.mcp.json.",
      ),
    ).toBe(
      "Clone viticci/remctl, run ./install.sh, see https://github.com/viticci/remctl and .mcp.json.",
    );

    const claudeDesktopPath = [
      "",
      "Users",
      "example",
      "Library",
      "Application Support",
      "Claude",
      "claude_desktop_config.json",
    ].join("/");
    const spacedProjectPath = [
      "",
      "Users",
      "example",
      "My Secret Project",
      ".mcp.json",
    ].join("/");
    const secretFile = ["", "Users", "secret", "file"].join("/");
    const dotPath = ["", "Users", "secret", "."].join("/");
    const dotDotPath = ["", "Users", "secret", ".."].join("/");
    const commaFolderPath = ["", "Users", "secret,folder", ".mcp.json"].join(
      "/",
    );
    const fileUriPath = `file://${["", "Users", "secret", "My Config.json"].join("/")}`;

    const pathCleaningCases: readonly (readonly [string, string, string])[] = [
      [
        "double-quoted macOS path with spaces",
        `Open "${claudeDesktopPath}"`,
        'Open "claude_desktop_config.json"',
      ],
      [
        "double-quoted project path with spaces",
        `Edit "${spacedProjectPath}"`,
        'Edit ".mcp.json"',
      ],
      [
        "single-quoted tilde path with spaces",
        "Edit '~/My Secret Project/.mcp.json'",
        "Edit '.mcp.json'",
      ],
      [
        "backtick-quoted user tilde path with spaces",
        "Run `~alice/My Secret Project/.mcp.json`",
        "Run `.mcp.json`",
      ],
      [
        "brace and angle bracket delimiters",
        `Check {${secretFile}} and <${secretFile}>`,
        "Check {file} and <file>",
      ],
      ["bare ~user/ reduced to ~/", "Check ~alice/", "Check ~/"],
      [
        "/. and /.. do not leak parent segment",
        `Check ${dotPath} and ${dotDotPath}`,
        "Check . and ..",
      ],
      [
        "comma-containing folder name",
        `Check ${commaFolderPath}`,
        "Check .mcp.json",
      ],
      [
        "non-HTTP URI scheme preserved",
        'Run open "raycast://extensions/viticci/remctl"',
        'Run open "raycast://extensions/viticci/remctl"',
      ],
      [
        "file:// URI still redacted",
        `Open "${fileUriPath}"`,
        'Open "My Config.json"',
      ],
    ];
    for (const [label, input, expected] of pathCleaningCases) {
      expect({ label, cleaned: cleanPathsInText(input) }).toEqual({
        label,
        cleaned: expected,
      });
    }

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
      agentReport: { kind: "parsed", report: duplicateParsed.report },
    });
    expect(duplicateFindings).toEqual([
      { check: "installed", status: "ok", cause: null, repair: null },
      { check: "identity", status: "ok", cause: null, repair: null },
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

  test("property check: worstStatus respects fail > warn > ok > skipped over every subset and permutation of statuses", () => {
    const rank: Readonly<Record<DoctorStatus, number>> = {
      skipped: 0,
      ok: 1,
      warn: 2,
      fail: 3,
    };
    const allStatuses: readonly DoctorStatus[] = [
      "skipped",
      "ok",
      "warn",
      "fail",
    ];
    for (const first of allStatuses) {
      for (const second of allStatuses) {
        for (const third of allStatuses) {
          const triple: readonly DoctorStatus[] = [first, second, third];
          const findings: readonly DoctorFinding[] = triple.map(
            (status, index) => ({
              check: `c${String(index)}`,
              status,
              cause: status === "fail" || status === "warn" ? "cause" : null,
              repair: status === "fail" || status === "warn" ? "repair" : null,
            }),
          );
          const expected = triple.reduce<DoctorStatus>(
            (best, current) => (rank[current] > rank[best] ? current : best),
            "skipped",
          );
          expect(worstStatus(findings)).toBe(expected);
        }
      }
    }
    expect(worstStatus([])).toBe("skipped");
  });

  test("property check: every non-ok RemCTL check status maps to warn or fail and always emits a repair without leaking detail", () => {
    const statuses = ["ok", "warn", "warning", "fail", "error", "unknown"];
    const fixes: readonly (string | null)[] = [
      null,
      "Run something",
      `Fix ~/secret-xyz/sub/.mcp.json`,
      `Fix ${["", "var", "folders", "secret-xyz", "app.conf"].join("/")}`,
    ];
    for (const status of statuses) {
      for (const fix of fixes) {
        const secretDetail = `secret-detail-${status}`;
        const findings = assembleFindings({
          installed: { kind: "found", path: "/bin/remctl" },
          identity: { kind: "ok", version: "2.8.0" },
          agentReport: {
            kind: "parsed",
            report: {
              ready: true,
              fullReady: true,
              hostTeamId: null,
              checks: [
                {
                  name: "probe_check",
                  status,
                  detail: secretDetail,
                  fix,
                },
              ],
            },
          },
        });
        const emitted = findings.find(
          (item) => item.check === "remctl:probe_check",
        );
        if (status === "ok") {
          expect(emitted).toBeUndefined();
        } else {
          expect(emitted).toBeDefined();
          const expectedStatus: DoctorStatus =
            status === "warn" || status === "warning" ? "warn" : "fail";
          expect(emitted?.status).toBe(expectedStatus);
          expect(emitted?.cause).toBe("probe_check");
          expect(emitted?.repair?.length).toBeGreaterThan(0);
          expect(JSON.stringify(emitted)).not.toContain(secretDetail);
          expect(JSON.stringify(emitted)).not.toContain("secret-xyz");
        }
      }
    }
  });
});
