import { describe, expect, test } from "bun:test";
import type { DoctorFinding, DoctorStatus } from "../src/doctor/finding.ts";
import { worstStatus } from "../src/doctor/finding.ts";
import { assembleFindings, cleanPathsInText } from "../src/doctor/rules.ts";

describe("B2: path cleaning class table and property checks", () => {
  test("cleanPathsInText handles quoted paths with spaces, delimiters, bare ~user/, /. and /.., commas, and URI schemes", () => {
    const secretFolder = "planted-secret-folder-9f8e";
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
      [
        "unquoted path with spaces before semicolon",
        `Update the remctl entry in ${["", "Users", "example", "Client Acme", ".mcp.json"].join("/")}; run remctl`,
        "Update the remctl entry in .mcp.json; run remctl",
      ],
      [
        "unquoted macOS Application Support path with spaces",
        `Update the remctl entry in ${claudeDesktopPath}; run remctl`,
        "Update the remctl entry in claude_desktop_config.json; run remctl",
      ],
      [
        "unquoted tilde path with spaces and second spaced path",
        "Edit ~/Client Acme/.mcp.json and /opt/My Project/.mcp.json.",
        "Edit .mcp.json and .mcp.json.",
      ],
      [
        "unquoted path with spaces before comma-space",
        `Check ${spacedProjectPath}, then run remctl`,
        "Check .mcp.json, then run remctl",
      ],
      [
        "unquoted path with spaces inside parentheses",
        `Check (${spacedProjectPath}) now`,
        "Check (.mcp.json) now",
      ],
      [
        "unquoted file:// URI with spaces",
        `Open file://${spacedProjectPath}; run remctl`,
        "Open .mcp.json; run remctl",
      ],
    ];
    for (const [label, input, expected] of pathCleaningCases) {
      expect({ label, cleaned: cleanPathsInText(input) }).toEqual({
        label,
        cleaned: expected,
      });
    }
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
          latestRelease: { kind: "ok", version: "2.8.0" },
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
