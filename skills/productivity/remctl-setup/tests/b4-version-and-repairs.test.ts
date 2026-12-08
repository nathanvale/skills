import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { assembleFindings } from "../src/doctor/rules.ts";
import {
  classifyUpgradeRoute,
  compareSemver,
  parseLatestReleaseVersion,
  parseSemver,
} from "../src/doctor/version.ts";
import {
  fakeRemctlScript,
  readFixture,
  runDoctorInProcess,
  writeExecutable,
} from "./support/fake-remctl.ts";

const RELEASE_TEAM_ID = "4W35M4UN6R";
const MAX_RELEASE_BYTES = 262_144;

function makePaddedReleaseJson(tag: string, exactBytes: number): string {
  const prefix = `{"tag_name":${JSON.stringify(tag)},"pad":"`;
  const suffix = '"}';
  const padLength = exactBytes - prefix.length - suffix.length;
  if (padLength < 0) {
    throw new Error("Target byte size too small for release JSON.");
  }
  return `${prefix}${"a".repeat(padLength)}${suffix}`;
}

async function runWithServer(
  handler: (req: Request) => Response | Promise<Response>,
  options: {
    readonly versionStdout?: string;
    readonly doctorStdout?: string;
    readonly lookupMs?: number;
    readonly beforeStop?: () => Promise<void> | void;
  } = {},
): Promise<{
  readonly data: unknown;
  readonly requestCount: number;
  readonly headers: Headers | null;
}> {
  let requestCount = 0;
  let headers: Headers | null = null;
  const server = Bun.serve({
    port: 0,
    fetch(req) {
      requestCount += 1;
      headers = req.headers;
      return handler(req);
    },
  });
  const home = testFolder("skills-remctl-b4-");
  try {
    const logFile = join(home, "spawn.log");
    writeExecutable(
      join(home, "bin", "remctl"),
      fakeRemctlScript({
        logFile,
        ...(options.versionStdout !== undefined
          ? { versionStdout: options.versionStdout }
          : {}),
        ...(options.doctorStdout !== undefined
          ? { doctorStdout: options.doctorStdout }
          : {}),
      }),
    );
    const res = await runDoctorInProcess({
      env: { HOME: home, PATH: "" },
      execArgv: ["--no-env-file"],
      latestReleaseUrl: `http://127.0.0.1:${String(server.port)}/releases/latest`,
      deadlines: {
        version: 3_000,
        doctor: 2_500,
        lookup: options.lookupMs ?? 500,
        shutdown: 500,
      },
    });
    expect(res.exitCode).toBe(0);
    await options.beforeStop?.();
    return { data: res.data, requestCount, headers };
  } finally {
    await server.stop(true);
    rmSync(home, { recursive: true, force: true });
  }
}

describe("B4: version check, upgrade route, lookup bounds, and known repairs", () => {
  test.each([
    { raw: "2.8.0", expected: [2, 8, 0] },
    { raw: "2.10.0", expected: [2, 10, 0] },
    { raw: "v2.8.0", expected: null },
    { raw: "2.8", expected: null },
    { raw: "2.8.0-beta.1", expected: null },
    { raw: "2.8.x", expected: null },
  ])("parseSemver($raw)", ({ raw, expected }) => {
    expect(parseSemver(raw)).toEqual(expected);
  });

  test.each([
    { installed: [2, 8, 0] as const, latest: [2, 8, 0] as const, expected: 0 },
    { installed: [2, 9, 0] as const, latest: [2, 8, 0] as const, expected: 1 },
    {
      installed: [2, 8, 0] as const,
      latest: [2, 10, 0] as const,
      expected: -1,
    },
    {
      installed: [2, 10, 0] as const,
      latest: [2, 8, 0] as const,
      expected: 1,
    },
    {
      installed: [3, 0, 0] as const,
      latest: [2, 99, 99] as const,
      expected: 1,
    },
  ])(
    "compareSemver($installed, $latest) === $expected",
    ({ installed, latest, expected }) => {
      expect(compareSemver(installed, latest)).toBe(expected);
    },
  );

  test.each([
    { body: '{"tag_name":"v2.8.0"}', expected: "2.8.0" },
    { body: '{"tag_name":"2.10.0"}', expected: "2.10.0" },
    { body: '{"tag_name":"v2.10.0"}', expected: "2.10.0" },
    { body: "{not json", expected: null },
    { body: "[]", expected: null },
    { body: "{}", expected: null },
    { body: '{"tag_name":42}', expected: null },
    { body: '{"tag_name":"release-2.8"}', expected: null },
    { body: '{"tag_name":"vv2.8.0"}', expected: null },
  ])("parseLatestReleaseVersion($body)", ({ body, expected }) => {
    expect(parseLatestReleaseVersion(body)).toBe(expected);
  });

  test.each([
    {
      label: "equal version is ok",
      installed: "2.8.0",
      latest: "2.8.0",
      hostTeamId: RELEASE_TEAM_ID,
      expectedStatus: "ok",
      expectedCause: null,
    },
    {
      label: "newer source build ahead of release is ok",
      installed: "2.9.0",
      latest: "2.8.0",
      hostTeamId: "ABC1234567",
      expectedStatus: "ok",
      expectedCause: null,
    },
    {
      label: "2.8.0 behind 2.10.0 warns behind-latest (numeric semver)",
      installed: "2.8.0",
      latest: "2.10.0",
      hostTeamId: RELEASE_TEAM_ID,
      expectedStatus: "warn",
      expectedCause: "behind-latest",
    },
  ])(
    "assembleFindings version comparison: $label",
    ({ installed, latest, hostTeamId, expectedStatus, expectedCause }) => {
      const findings = assembleFindings({
        installed: { kind: "found", path: "/bin/remctl" },
        identity: { kind: "ok", version: installed },
        latestRelease: { kind: "ok", version: latest },
        agentReport: {
          kind: "parsed",
          report: {
            ready: true,
            fullReady: true,
            hostTeamId,
            checks: [],
          },
        },
      });
      const versionFinding = findings.find((item) => item.check === "version");
      expect(versionFinding?.status).toBe(expectedStatus);
      expect(versionFinding?.cause).toBe(expectedCause);
    },
  );

  test("upgrade route picks download for release signer, source for other signer, and both when hostTeamId is null or report failed", () => {
    expect(classifyUpgradeRoute(RELEASE_TEAM_ID)).toBe("download");
    expect(classifyUpgradeRoute("ABC1234567")).toBe("source");
    expect(classifyUpgradeRoute(null)).toBe("both");
    expect(classifyUpgradeRoute("")).toBe("both");

    const buildBehind = (
      agentReport: Parameters<typeof assembleFindings>[0]["agentReport"],
    ) =>
      assembleFindings({
        installed: { kind: "found", path: "/bin/remctl" },
        identity: { kind: "ok", version: "2.8.0" },
        latestRelease: { kind: "ok", version: "2.10.0" },
        agentReport,
      }).find((item) => item.check === "version");

    const parsedReport = (hostTeamId: string | null) => ({
      kind: "parsed" as const,
      report: { ready: true, fullReady: true, hostTeamId, checks: [] },
    });

    expect(buildBehind(parsedReport(RELEASE_TEAM_ID))).toEqual({
      check: "version",
      status: "warn",
      cause: "behind-latest",
      repair:
        "Download RemCTL-arm64.dmg from the latest release and open 'Install RemCTL'.",
    });

    expect(buildBehind(parsedReport("ABC1234567"))).toEqual({
      check: "version",
      status: "warn",
      cause: "behind-latest",
      repair: "Run `git pull`, then `./install.sh --from-source`.",
    });

    const nullTeam = buildBehind(parsedReport(null));
    expect(nullTeam?.repair).toContain("RemCTL-arm64.dmg");
    expect(nullTeam?.repair).toContain("./install.sh --from-source");

    const failedReport = buildBehind({
      kind: "failed",
      cause: "doctor-timeout",
      repair: "Rerun doctor.",
    });
    expect(failedReport?.repair).toContain("RemCTL-arm64.dmg");
    expect(failedReport?.repair).toContain("./install.sh --from-source");
  });

  test("automation targetNotRunning replaces RemCTL repair text with open -g -a Reminders", () => {
    const checkWith = (detail: string, fix: string) =>
      assembleFindings({
        installed: { kind: "found", path: "/bin/remctl" },
        identity: { kind: "ok", version: "2.8.0" },
        latestRelease: { kind: "ok", version: "2.8.0" },
        agentReport: {
          kind: "parsed",
          report: {
            ready: true,
            fullReady: true,
            hostTeamId: RELEASE_TEAM_ID,
            checks: [{ name: "automation", status: "warn", detail, fix }],
          },
        },
      }).find((item) => item.check === "remctl:automation");

    expect(
      checkWith(
        "Capability Host Automation access: targetNotRunning",
        "Some upstream RemCTL repair text",
      ),
    ).toEqual({
      check: "remctl:automation",
      status: "warn",
      cause: "automation",
      repair: "open -g -a Reminders",
    });

    expect(
      checkWith(
        "Capability Host Automation access: denied",
        "Grant Automation in System Settings",
      ),
    ).toEqual({
      check: "remctl:automation",
      status: "warn",
      cause: "automation",
      repair: "Grant Automation in System Settings",
    });
  });

  test("installed or identity failure skips version without making any network fetch", async () => {
    let requestCount = 0;
    const server = Bun.serve({
      port: 0,
      fetch() {
        requestCount += 1;
        return new Response('{"tag_name":"v2.8.0"}', { status: 200 });
      },
    });
    const home = testFolder("skills-remctl-b4-skip-");
    try {
      const missingRes = await runDoctorInProcess({
        env: { HOME: home, PATH: join(home, "empty") },
        execArgv: ["--no-env-file"],
        latestReleaseUrl: `http://127.0.0.1:${String(server.port)}/releases/latest`,
      });
      expect(missingRes.data).toMatchObject({
        checks: [
          { check: "installed", status: "fail", cause: "not-installed" },
          { check: "identity", status: "skipped", cause: null, repair: null },
          { check: "version", status: "skipped", cause: null, repair: null },
          { check: "ready", status: "skipped", cause: null, repair: null },
        ],
      });
      expect(requestCount).toBe(0);

      writeExecutable(
        join(home, "bin", "remctl"),
        fakeRemctlScript({
          logFile: join(home, "kerb.log"),
          versionStdout: "remctl 3.18\n",
        }),
      );
      const identityRes = await runDoctorInProcess({
        env: { HOME: home, PATH: "" },
        execArgv: ["--no-env-file"],
        latestReleaseUrl: `http://127.0.0.1:${String(server.port)}/releases/latest`,
      });
      expect(identityRes.data).toMatchObject({
        checks: [
          { check: "installed", status: "ok", cause: null, repair: null },
          { check: "identity", status: "fail", cause: "not-remctl" },
          { check: "version", status: "skipped", cause: null, repair: null },
          { check: "ready", status: "skipped", cause: null, repair: null },
        ],
      });
      expect(requestCount).toBe(0);
    } finally {
      await server.stop(true);
      rmSync(home, { recursive: true, force: true });
    }
  });

  const latestUnknownReport = {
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
  };

  test("live lookup sends explicit User-Agent and Accept headers", async () => {
    const okRun = await runWithServer(
      () => new Response('{"tag_name":"v2.8.0"}', { status: 200 }),
    );
    expect(okRun.requestCount).toBe(1);
    expect(okRun.headers?.get("user-agent")).toBe("remctl-setup-doctor");
    expect(okRun.headers?.get("accept")).toBe("application/vnd.github+json");
  });

  test("live lookup accepts an exact 256 KiB release response", async () => {
    const okRun = await runWithServer(
      () =>
        new Response(makePaddedReleaseJson("v2.8.0", MAX_RELEASE_BYTES), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    expect(okRun.requestCount).toBe(1);
    expect(okRun.data).toEqual({
      worst: "ok",
      checks: [
        { check: "installed", status: "ok", cause: null, repair: null },
        { check: "identity", status: "ok", cause: null, repair: null },
        { check: "version", status: "ok", cause: null, repair: null },
        { check: "ready", status: "ok", cause: null, repair: null },
      ],
    });
  });

  test("live lookup warns behind-latest when installed version trails latest release", async () => {
    const behindRun = await runWithServer(
      () =>
        new Response('{"tag_name":"v2.10.0"}', {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      { doctorStdout: readFixture("agent-report-ok.json") },
    );
    expect(behindRun.data).toEqual({
      worst: "warn",
      checks: [
        { check: "installed", status: "ok", cause: null, repair: null },
        { check: "identity", status: "ok", cause: null, repair: null },
        {
          check: "version",
          status: "warn",
          cause: "behind-latest",
          repair:
            "Download RemCTL-arm64.dmg from the latest release and open 'Install RemCTL'.",
        },
        { check: "ready", status: "ok", cause: null, repair: null },
      ],
    });
  });

  test.each([
    {
      label: "HTTP 500",
      handler: () => new Response("server error", { status: 500 }),
    },
    {
      label: "malformed JSON",
      handler: () => new Response("{broken", { status: 200 }),
    },
    {
      label: "invalid semver tag",
      handler: () =>
        new Response('{"tag_name":"release-2.8"}', { status: 200 }),
    },
    {
      label: "262,145 bytes Content-Length overflow",
      handler: () =>
        new Response(makePaddedReleaseJson("v2.8.0", MAX_RELEASE_BYTES + 1), {
          status: 200,
        }),
    },
    {
      label: "chunked ReadableStream > 262,144 bytes without Content-Length",
      handler: () => {
        const payload = new TextEncoder().encode(
          makePaddedReleaseJson("v2.8.0", MAX_RELEASE_BYTES + 1),
        );
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const chunkSize = 16_384;
            for (
              let offset = 0;
              offset < payload.byteLength;
              offset += chunkSize
            ) {
              controller.enqueue(payload.subarray(offset, offset + chunkSize));
            }
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      },
    },
  ])("live lookup warns latest-unknown on $label", async ({ handler }) => {
    const res = await runWithServer(handler);
    expect(res.data).toEqual(latestUnknownReport);
  });

  test("live lookup cancels mid-body stall on lookup deadline and warns latest-unknown", async () => {
    let serverObservedCancel = false;
    let observedBeforeStop = false;
    let resolveCancel: (() => void) | null = null;
    const cancelObserved = new Promise<void>((resolve) => {
      resolveCancel = resolve;
    });
    const markCancelled = (): void => {
      serverObservedCancel = true;
      resolveCancel?.();
    };
    const res = await runWithServer(
      (req) => {
        req.signal.addEventListener("abort", markCancelled, { once: true });
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"tag_name":"v2'));
          },
          cancel() {
            markCancelled();
          },
        });
        return new Response(stream, { status: 200 });
      },
      {
        lookupMs: 200,
        async beforeStop() {
          if (!serverObservedCancel) {
            const waitGuard = setTimeout(() => {
              resolveCancel?.();
            }, 1_000);
            try {
              await cancelObserved;
            } finally {
              clearTimeout(waitGuard);
            }
          }
          observedBeforeStop = serverObservedCancel;
        },
      },
    );
    expect(observedBeforeStop).toBe(true);
    expect(res.data).toEqual(latestUnknownReport);
  });
});
