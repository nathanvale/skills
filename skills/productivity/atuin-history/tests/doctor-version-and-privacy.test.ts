import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { testFolder } from "@repo/test-support";
import { createAtuinHistoryCli } from "../src/cli.ts";
import { runDoctor } from "../src/doctor/run.ts";
import {
  DOCTOR_DEADLINES,
  extractDoctorData,
  runDoctorInProcess,
  startReleaseServer,
  writeFakeVersionAtuin,
} from "./support/doctor-harness.ts";

const LATEST_RELEASE_BYTE_CAP = 262_144;

function chunkedJsonResponse(
  tagName: string,
  targetBytes: number,
  chunkSize: number,
): Response {
  const prefix = `{"tag_name":"${tagName}","pad":"`;
  const suffix = '"}';
  const padLength =
    targetBytes - Buffer.byteLength(prefix) - Buffer.byteLength(suffix);
  if (padLength < 0) {
    throw new Error("Target bytes smaller than JSON envelope.");
  }
  const fullBytes = new TextEncoder().encode(
    `${prefix}${"a".repeat(padLength)}${suffix}`,
  );
  if (fullBytes.byteLength !== targetBytes) {
    throw new Error(
      `Expected ${String(targetBytes)} bytes, got ${String(fullBytes.byteLength)}.`,
    );
  }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < fullBytes.byteLength; offset += chunkSize) {
        controller.enqueue(fullBytes.subarray(offset, offset + chunkSize));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

type VersionScenario = {
  readonly name: string;
  readonly pinVersion?: string;
  readonly handler: () => Response | Promise<Response>;
  readonly expectedStatus: string;
  readonly expectedCause: string;
  readonly lookupDeadline?: number;
};

const VERSION_SCENARIOS: readonly VersionScenario[] = [
  {
    name: "equal-v-tag",
    handler: () => Response.json({ tag_name: "v18.26.0" }),
    expectedStatus: "ok",
    expectedCause: "up-to-date",
  },
  {
    name: "numeric-18.25.1-newer-than-18.9.0",
    pinVersion: "18.25.1",
    handler: () => Response.json({ tag_name: "v18.9.0" }),
    expectedStatus: "ok",
    expectedCause: "up-to-date",
  },
  {
    name: "numeric-18.9.0-older-than-18.25.1",
    pinVersion: "18.9.0",
    handler: () => Response.json({ tag_name: "v18.25.1" }),
    expectedStatus: "warn",
    expectedCause: "update-available",
  },
  {
    name: "server-500",
    handler: () => new Response("internal error", { status: 500 }),
    expectedStatus: "warn",
    expectedCause: "latest-unknown",
  },
  {
    name: "malformed-json",
    handler: () => new Response("{not-json", { status: 200 }),
    expectedStatus: "warn",
    expectedCause: "latest-unknown",
  },
  {
    name: "oversized-body",
    handler: () =>
      new Response(
        JSON.stringify({
          tag_name: "v18.26.0",
          padding: "x".repeat(300_000),
        }),
        { status: 200 },
      ),
    expectedStatus: "warn",
    expectedCause: "latest-unknown",
  },
  {
    name: "stalled-server",
    handler: () =>
      new Promise<Response>(() => {
        return;
      }),
    expectedStatus: "warn",
    expectedCause: "latest-unknown",
    lookupDeadline: 150,
  },
];

describe("A7: doctor version lookup, refusal, and crash isolation", () => {
  test.each(VERSION_SCENARIOS)(
    "version check handles $name -> $expectedStatus ($expectedCause)",
    async (scenario) => {
      const scratch = testFolder(`skills-atuin-t4-ver-${scenario.name}-`);
      const server = startReleaseServer(scenario.handler);
      try {
        const home = join(scratch, "user-home");
        const binDir = join(scratch, "bin");
        writeFakeVersionAtuin(join(binDir, "atuin"), {
          stdout: "atuin 18.26.0\n",
        });
        const pinFile = join(scratch, "mise.toml");
        writeFileSync(
          pinFile,
          `[tools]\natuin = "${scenario.pinVersion ?? "18.26.0"}"\n`,
          "utf8",
        );

        const startedAt = performance.now();
        const run = await runDoctorInProcess({
          env: { HOME: home, PATH: binDir },
          cwd: scratch,
          pinFile,
          latestReleaseUrl: server.url,
          deadlines: {
            atuin: 1_000,
            lookup: scenario.lookupDeadline ?? 1_000,
          },
        });
        const elapsedMs = performance.now() - startedAt;
        if (scenario.lookupDeadline !== undefined) {
          expect(elapsedMs).toBeLessThan(2_000);
        }
        expect(run.exitCode).toBe(0);
        const versionCheck = extractDoctorData(run.data).checks[2];
        expect(versionCheck?.check).toBe("version");
        expect(versionCheck?.status).toBe(scenario.expectedStatus);
        expect(versionCheck?.cause).toBe(scenario.expectedCause);
      } finally {
        await server.stop();
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  );

  test("streaming reader warns latest-unknown when chunked response without Content-Length exceeds 256 KiB", async () => {
    const server = startReleaseServer(() =>
      chunkedJsonResponse("v18.27.0", 300_000, 32_768),
    );
    const scratch = testFolder("skills-atuin-t4-chunked-over-");
    try {
      const binDir = join(scratch, "bin");
      writeFakeVersionAtuin(join(binDir, "atuin"), {
        stdout: "atuin 18.26.0\n",
      });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: scratch, PATH: binDir },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });

      expect(run.exitCode).toBe(0);
      const versionCheck = extractDoctorData(run.data).checks[2];
      expect(versionCheck?.check).toBe("version");
      expect(versionCheck?.status).toBe("warn");
      expect(versionCheck?.cause).toBe("latest-unknown");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("streaming reader accepts exact 262,144-byte chunked body and rejects 262,145-byte chunked body", async () => {
    const scratch = testFolder("skills-atuin-t4-chunked-boundary-");
    const exactServer = startReleaseServer(() =>
      chunkedJsonResponse("v18.27.0", LATEST_RELEASE_BYTE_CAP, 16_384),
    );
    const overByOneServer = startReleaseServer(() =>
      chunkedJsonResponse("v18.27.0", LATEST_RELEASE_BYTE_CAP + 1, 16_384),
    );
    try {
      const binDir = join(scratch, "bin");
      writeFakeVersionAtuin(join(binDir, "atuin"), {
        stdout: "atuin 18.26.0\n",
      });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const exactRun = await runDoctorInProcess({
        env: { HOME: scratch, PATH: binDir },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: exactServer.url,
      });
      expect(exactRun.exitCode).toBe(0);
      const exactCheck = extractDoctorData(exactRun.data).checks[2];
      expect(exactCheck?.status).toBe("warn");
      expect(exactCheck?.cause).toBe("update-available");

      const overRun = await runDoctorInProcess({
        env: { HOME: scratch, PATH: binDir },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: overByOneServer.url,
      });
      expect(overRun.exitCode).toBe(0);
      const overCheck = extractDoctorData(overRun.data).checks[2];
      expect(overCheck?.status).toBe("warn");
      expect(overCheck?.cause).toBe("latest-unknown");
    } finally {
      await exactServer.stop();
      await overByOneServer.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("streaming reader settles under lookup deadline when server stalls mid-body after 200 OK headers", async () => {
    const server = startReleaseServer(() => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode('{"tag_name":"v18.27.0"'),
          );
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    const scratch = testFolder("skills-atuin-t4-midbody-stall-");
    try {
      const binDir = join(scratch, "bin");
      writeFakeVersionAtuin(join(binDir, "atuin"), {
        stdout: "atuin 18.26.0\n",
      });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const startedAt = performance.now();
      const run = await runDoctorInProcess({
        env: { HOME: scratch, PATH: binDir },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        deadlines: { atuin: 1_000, lookup: 150 },
      });
      const elapsedMs = performance.now() - startedAt;

      expect(elapsedMs).toBeLessThan(2_000);
      expect(run.exitCode).toBe(0);
      const versionCheck = extractDoctorData(run.data).checks[2];
      expect(versionCheck?.check).toBe("version");
      expect(versionCheck?.status).toBe("warn");
      expect(versionCheck?.cause).toBe("latest-unknown");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("refuses without --no-env-file before any lookup or spawn", async () => {
    let hitCount = 0;
    const server = startReleaseServer(() => {
      hitCount += 1;
      return Response.json({ tag_name: "v18.26.0" });
    });
    const scratch = testFolder("skills-atuin-t4-noenv-");
    try {
      const run = await runDoctorInProcess({
        env: { HOME: scratch, PATH: "" },
        cwd: scratch,
        pinFile: join(scratch, "mise.toml"),
        latestReleaseUrl: server.url,
        execArgv: [],
      });
      expect(run.exitCode).toBe(3);
      expect(run.causeCode).toBe("DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED");
      expect(hitCount).toBe(0);
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("turns a thrown check into fail check-crashed without leaking error.message", async () => {
    const scratch = testFolder("skills-atuin-t4-crash-");
    try {
      const binDir = join(scratch, "bin");
      writeFakeVersionAtuin(join(binDir, "atuin"), {
        stdout: "atuin 18.26.0\n",
      });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");
      const runtime = createAtuinHistoryCli({
        env: { HOME: scratch, PATH: binDir },
        cwd: scratch,
        execArgv: ["--no-env-file"],
        now: () => new Date("2026-12-07T00:00:00.000Z"),
        pinFile,
        latestReleaseUrl: "http://127.0.0.1:1/unused",
        deadlines: DOCTOR_DEADLINES,
      });

      const outcome = await runDoctor({
        programs: {
          inspect: () => {
            throw new Error("planted-crash-secret");
          },
        },
        boundary: runtime.contract.boundary,
        signal: new AbortController().signal,
        env: { HOME: scratch, PATH: binDir },
        cwd: scratch,
        execArgv: ["--no-env-file"],
        now: () => new Date("2026-12-07T00:00:00.000Z"),
        pinFile,
        latestReleaseUrl: "http://127.0.0.1:1/unused",
        deadlines: DOCTOR_DEADLINES,
      });

      expect(outcome.ok).toBe(true);
      if (outcome.ok) {
        expect(outcome.worst).toBe("fail");
        expect(outcome.checks[0]?.check).toBe("installed");
        expect(outcome.checks[0]?.status).toBe("fail");
        expect(outcome.checks[0]?.cause).toBe("check-crashed");
        expect(JSON.stringify(outcome)).not.toContain("planted-crash-secret");
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe("A5: doctor output privacy boundary", () => {
  test("no doctor stream holds planted secrets or fictional home in link or real spelling", async () => {
    const plantedSecret = "PLANTED_DOCTOR_SECRET_9991";
    const server = startReleaseServer(() =>
      Response.json({
        tag_name: "v18.27.0",
        body: plantedSecret,
      }),
    );
    const scratch = testFolder("skills-atuin-t4-privacy-");
    try {
      const realHome = join(scratch, "real-fictional-home");
      const linkedHome = join(scratch, "link-fictional-home");
      mkdirSync(join(realHome, ".config", "mise"), { recursive: true });
      symlinkSync(realHome, linkedHome);

      const miseBin = join(
        realHome,
        ".local",
        "share",
        "mise",
        "installs",
        "atuin",
        "18.26.0",
        "atuin",
      );
      writeFakeVersionAtuin(miseBin, {
        stdout: "atuin 18.26.0 (NO_GIT)\n",
        stderr: `warning ${plantedSecret} at ${realHome}\n`,
      });
      const pinFile = join(realHome, "skill", "mise.toml");
      mkdirSync(dirname(pinFile), { recursive: true });
      writeFileSync(pinFile, '[tools]\natuin = "18.26.1"\n', "utf8");

      const run = await runDoctorInProcess({
        env: {
          HOME: linkedHome,
          PATH: dirname(miseBin),
          MISE_GLOBAL_CONFIG_FILE: join(
            linkedHome,
            ".config",
            "mise",
            "config.toml",
          ),
        },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });

      expect(run.exitCode).toBe(0);
      const data = extractDoctorData(run.data);
      expect(data.worst).toBe("warn");
      expect(data.checks.map((c) => c.check)).toEqual([
        "installed",
        "pin",
        "version",
        "shell-hook",
        "filters",
        "database",
        "agent-read",
      ]);
      expect(data.checks[0]).toEqual({
        check: "installed",
        status: "ok",
        cause: "installed-ok",
      });
      expect(data.checks[1]?.status).toBe("warn");
      expect(data.checks[1]?.cause).toBe("pin-mismatch");
      expect(data.checks[1]?.route).toBe("mise-managed");
      expect(data.checks[1]?.repair).toContain("~/.config/mise/config.toml");
      expect(data.checks[2]?.status).toBe("warn");
      expect(data.checks[2]?.cause).toBe("update-available");
      expect(data.checks[2]?.repair).toContain("~/skill/mise.toml");

      const realHomeCanonical = realpathSync(realHome);
      const forbidden = [
        plantedSecret,
        realHome,
        linkedHome,
        realHomeCanonical,
        ["", "private", "var", ""].join("/"),
        ["", "var", "folders", ""].join("/"),
      ];
      const findLeaks = (text: string): readonly string[] =>
        forbidden.filter((token) => text.includes(token));

      expect(findLeaks(run.serialized)).toEqual([]);
      expect(findLeaks(realHomeCanonical)).toContain(realHomeCanonical);
      expect(findLeaks(plantedSecret)).toContain(plantedSecret);
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
