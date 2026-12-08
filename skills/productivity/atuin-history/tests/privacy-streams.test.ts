import { describe, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import {
  createFakeAtuinHarness,
  makeFixtureEntry,
  parseEnvelope,
} from "./support/fake-atuin.ts";

const PLANTED_SECRETS = {
  argToken: "SECRET_ARG_TOKEN_987654",
  rawCommand:
    "curl --header=Authorization:Bearer_SECRET_ARG_TOKEN_987654 https://vault.internal/SECRET_PATH_XYZ",
  cwdSecret: "/workspace/SECRET_CWD_PROJECT_ALPHA",
  hostnameSecret: "SECRET_HOST_WORKSTATION:HOST999",
  sessionSecret: "01900000-0000-7000-8000-SECRET999999",
  authorSecret: "SECRET_PERSON_LOGIN",
  stderrSecret: "fatal: SECRET_STDERR_DETAIL_443322",
  querySecret: "SECRET_QUERY_NEEDLE_112233",
  varPath: ["", "var", "folders", "zz", "SECRET_VAR_HOME"].join("/"),
  privateVarPath: [
    "",
    "private",
    "var",
    "folders",
    "zz",
    "SECRET_VAR_HOME",
  ].join("/"),
} as const;

function assertNoSecretsInStreams(
  streams: { readonly stdout: string; readonly stderr: string },
  extraForbidden: readonly string[],
): void {
  const combined = `${streams.stdout}\n${streams.stderr}`;
  const forbidden = [
    PLANTED_SECRETS.argToken,
    "SECRET_PATH_XYZ",
    "vault.internal",
    PLANTED_SECRETS.cwdSecret,
    "SECRET_CWD_PROJECT_ALPHA",
    PLANTED_SECRETS.hostnameSecret,
    "SECRET_HOST_WORKSTATION",
    PLANTED_SECRETS.sessionSecret,
    PLANTED_SECRETS.authorSecret,
    PLANTED_SECRETS.stderrSecret,
    PLANTED_SECRETS.querySecret,
    PLANTED_SECRETS.varPath,
    PLANTED_SECRETS.privateVarPath,
    "SECRET_VAR_HOME",
    ...extraForbidden,
  ];
  for (const token of forbidden) {
    if (token.length > 0) {
      expect(combined).not.toContain(token);
    }
  }
}

describe("A5: privacy invariant on read and refusal streams", () => {
  test("positive control: fake atuin emits stdout and stderr before terminating on killSignal", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      killSignal: "SIGTERM",
      stdout: `${PLANTED_SECRETS.rawCommand}\n`,
      stderr: PLANTED_SECRETS.stderrSecret,
    });
    try {
      const proc = Bun.spawnSync([join(harness.binDir, "atuin")], {
        cwd: harness.cwdDir,
        env: harness.closedEnv({
          ATUIN_SESSION: PLANTED_SECRETS.sessionSecret,
        }),
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(proc.signalCode).toBe("SIGTERM");
      expect(proc.stdout.toString()).toContain(PLANTED_SECRETS.argToken);
      expect(proc.stderr.toString()).toContain(PLANTED_SECRETS.stderrSecret);
    } finally {
      harness.cleanup();
    }
  });

  test("recent and search success outputs match schema and never leak planted secrets or home spellings", () => {
    const harness = createFakeAtuinHarness({
      requireSession: true,
      entries: [
        makeFixtureEntry({
          timestamp: "2026-12-07T04:00:00.000000000Z",
          command: PLANTED_SECRETS.rawCommand,
          cwd: PLANTED_SECRETS.cwdSecret,
          hostname: PLANTED_SECRETS.hostnameSecret,
          session: PLANTED_SECRETS.sessionSecret,
          author: PLANTED_SECRETS.authorSecret,
          author_kind: "user",
          shell: "zsh",
        }),
        makeFixtureEntry({
          timestamp: "2026-12-07T04:01:00.000000000Z",
          command: `cat ${PLANTED_SECRETS.varPath} ${PLANTED_SECRETS.privateVarPath}`,
          cwd: PLANTED_SECRETS.privateVarPath,
          hostname: PLANTED_SECRETS.hostnameSecret,
          session: PLANTED_SECRETS.sessionSecret,
          author: PLANTED_SECRETS.authorSecret,
          author_kind: "user",
          shell: "bash",
        }),
      ],
    });
    try {
      const homeReal = realpathSync(harness.homeDir);
      const extraForbidden = [harness.homeDir, homeReal];

      const expectedSuccessData = {
        schemaVersion: 3,
        entries: [
          {
            time: "2026-12-07T04:00:00.000000000Z",
            exit: 0,
            outcome: "success",
            durationMs: 42,
            author: "user",
            shell: "zsh",
            location: "elsewhere",
            program: "curl",
            optionNames: ["--header"],
            argumentCount: 2,
          },
          {
            time: "2026-12-07T04:01:00.000000000Z",
            exit: 0,
            outcome: "success",
            durationMs: 42,
            author: "user",
            shell: "bash",
            location: "elsewhere",
            program: "cat",
            optionNames: [],
            argumentCount: 2,
          },
        ],
      };
      const expectedPlainStdout = `2 history entries.\n${JSON.stringify(expectedSuccessData, null, 2)}\n`;

      const recentJson = harness.runBundle(["recent", "--json"], {
        envOverrides: { ATUIN_SESSION: PLANTED_SECRETS.sessionSecret },
      });
      expect({
        exitCode: recentJson.exitCode,
        stderr: recentJson.stderr,
      }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      const recentEnvelope = parseEnvelope(recentJson.stdout);
      expect(recentEnvelope.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(recentEnvelope.data).toEqual(expectedSuccessData);
      assertNoSecretsInStreams(recentJson, extraForbidden);

      const recentPlain = harness.runBundle(["recent"], {
        envOverrides: { ATUIN_SESSION: PLANTED_SECRETS.sessionSecret },
      });
      expect({
        exitCode: recentPlain.exitCode,
        stderr: recentPlain.stderr,
      }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(recentPlain.stdout).toBe(expectedPlainStdout);
      assertNoSecretsInStreams(recentPlain, extraForbidden);

      const searchJson = harness.runBundle(
        ["search", "--json", "--", PLANTED_SECRETS.querySecret],
        { envOverrides: { ATUIN_SESSION: PLANTED_SECRETS.sessionSecret } },
      );
      expect({
        exitCode: searchJson.exitCode,
        stderr: searchJson.stderr,
      }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      const searchEnvelope = parseEnvelope(searchJson.stdout);
      expect(searchEnvelope.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(searchEnvelope.data).toEqual(expectedSuccessData);
      assertNoSecretsInStreams(searchJson, extraForbidden);

      const searchPlain = harness.runBundle(
        ["search", "--", PLANTED_SECRETS.querySecret],
        { envOverrides: { ATUIN_SESSION: PLANTED_SECRETS.sessionSecret } },
      );
      expect({
        exitCode: searchPlain.exitCode,
        stderr: searchPlain.stderr,
      }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(searchPlain.stdout).toBe(expectedPlainStdout);
      assertNoSecretsInStreams(searchPlain, extraForbidden);
    } finally {
      harness.cleanup();
    }
  });

  const refusalCases = [
    {
      label: "search-failed with secret stderr and stdout",
      scenario: {
        requireSession: true,
        exitCode: 1,
        stdout: `leak ${PLANTED_SECRETS.rawCommand}\n`,
        stderr: `${PLANTED_SECRETS.stderrSecret} ${PLANTED_SECRETS.varPath} ${PLANTED_SECRETS.privateVarPath} ${PLANTED_SECRETS.querySecret}\n`,
      },
      expectedCause: "DOMAIN_ATUIN_HISTORY_SEARCH_FAILED",
    },
    {
      label: "malformed output with secret payload",
      scenario: {
        requireSession: true,
        exitCode: 0,
        stdout: `BROKEN ${PLANTED_SECRETS.rawCommand} ${PLANTED_SECRETS.cwdSecret}\n`,
        stderr: PLANTED_SECRETS.stderrSecret,
      },
      expectedCause: "DOMAIN_ATUIN_HISTORY_MALFORMED_OUTPUT",
    },
    {
      label: "signal termination with secret stderr",
      scenario: {
        requireSession: true,
        killSignal: "SIGTERM" as const,
        stderr: PLANTED_SECRETS.stderrSecret,
      },
      expectedCause: "DOMAIN_ATUIN_HISTORY_SIGNAL",
    },
  ] as const;

  test.each(refusalCases)("refusal stream privacy: $label", (item) => {
    const harness = createFakeAtuinHarness(item.scenario);
    try {
      const homeReal = realpathSync(harness.homeDir);
      const extraForbidden = [harness.homeDir, homeReal];

      const jsonRun = harness.runBundle(
        ["search", "--json", "--", PLANTED_SECRETS.querySecret],
        { envOverrides: { ATUIN_SESSION: PLANTED_SECRETS.sessionSecret } },
      );
      expect({ exitCode: jsonRun.exitCode, stderr: jsonRun.stderr }).toEqual({
        exitCode: 3,
        stderr: "",
      });
      const envelope = parseEnvelope(jsonRun.stdout);
      expect(envelope.causeCode).toBe(item.expectedCause);
      expect(envelope.data).toBeNull();
      assertNoSecretsInStreams(jsonRun, extraForbidden);

      const plainRun = harness.runBundle(
        ["search", "--", PLANTED_SECRETS.querySecret],
        { envOverrides: { ATUIN_SESSION: PLANTED_SECRETS.sessionSecret } },
      );
      expect({
        exitCode: plainRun.exitCode,
        stdout: plainRun.stdout,
      }).toEqual({
        exitCode: 3,
        stdout: "",
      });
      expect(plainRun.stderr).toContain(`[${item.expectedCause}]`);
      assertNoSecretsInStreams(plainRun, extraForbidden);
    } finally {
      harness.cleanup();
    }
  });

  test("usage refusal stream never leaks query or home spellings", () => {
    const harness = createFakeAtuinHarness({ requireSession: true });
    try {
      const homeReal = realpathSync(harness.homeDir);
      const extraForbidden = [harness.homeDir, homeReal];

      const usageRefusal = harness.runBundle([
        "search",
        `--after=-${PLANTED_SECRETS.querySecret}`,
        "--json",
        "--",
        PLANTED_SECRETS.querySecret,
      ]);
      expect(usageRefusal.exitCode).toBe(2);
      expect(parseEnvelope(usageRefusal.stdout).causeCode).toBe(
        "USAGE_INVALID_INVOCATION",
      );
      assertNoSecretsInStreams(usageRefusal, extraForbidden);
    } finally {
      harness.cleanup();
    }
  });
});
