import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { testFolder } from "@repo/test-support";
import { writeFakeDoctorAtuin } from "./support/doctor-harness.ts";

const bundlePath = resolve(import.meta.dir, "..", "dist", "cli.mjs");

async function reserveClosedLocalPort(): Promise<number> {
  return await new Promise<number>((resolvePort, rejectPort) => {
    const server = createServer();
    server.once("error", rejectPort);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        server.close(() => {
          rejectPort(new Error("Expected numeric TCP address."));
        });
        return;
      }
      const port = address.port;
      server.close((closeErr) => {
        if (closeErr !== undefined) {
          rejectPort(closeErr);
        } else {
          resolvePort(port);
        }
      });
    });
  });
}

function parseEnvelope(stdout: string): {
  readonly commandIdentity: string;
  readonly causeCode: string;
  readonly exitCode: number;
  readonly data: unknown;
} {
  const parsed: unknown = JSON.parse(stdout);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Expected JSON envelope, got: ${stdout}`);
  }
  const result: unknown = Reflect.get(parsed, "result");
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    throw new Error(`Expected result object, got: ${stdout}`);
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

describe("doctor bundle offline and invocation tests", () => {
  test("bundle doctor succeeds offline with HTTPS_PROXY at a closed local port and warns latest-unknown", async () => {
    const closedPort = await reserveClosedLocalPort();
    const scratch = testFolder("skills-atuin-t4-bundle-");
    try {
      const realHome = join(scratch, "real-home");
      const linkedHome = join(scratch, "linked-home");
      const binDir = join(realHome, ".atuin", "bin");
      const tmpDir = join(scratch, "tmp");
      const plantedSecret = "BUNDLE_PLANTED_SECRET_4412";
      mkdirSync(tmpDir, { recursive: true });
      const dbPath = join(realHome, ".local", "share", "atuin", "history.db");
      mkdirSync(dirname(dbPath), { recursive: true });
      writeFileSync(dbPath, "sqlite", "utf8");
      writeFileSync(
        join(realHome, ".zshrc"),
        'eval "$(atuin init zsh)"\n',
        "utf8",
      );
      writeFakeDoctorAtuin(join(binDir, "atuin"), {
        version: {
          stdout: "atuin 18.26.0 (NO_GIT)\n",
          stderr: `diagnostic ${plantedSecret} ${realHome}\n`,
        },
        info: { stdout: `client db path: "${dbPath}"\n` },
      });
      symlinkSync(realHome, linkedHome);

      const envExecutable = Bun.which("env");
      const envDir = envExecutable !== null ? dirname(envExecutable) : "";
      const closedPath = envDir !== "" ? `${binDir}:${envDir}` : binDir;

      const proc = Bun.spawnSync(
        [process.execPath, "--no-env-file", bundlePath, "doctor", "--json"],
        {
          cwd: scratch,
          env: {
            PATH: closedPath,
            HOME: linkedHome,
            SHELL: "/bin/zsh",
            TMPDIR: tmpDir,
            HTTPS_PROXY: `http://127.0.0.1:${String(closedPort)}`,
            https_proxy: `http://127.0.0.1:${String(closedPort)}`,
          },
          stdout: "pipe",
          stderr: "pipe",
          timeout: 10_000,
        },
      );

      const stdout = proc.stdout.toString();
      const stderr = proc.stderr.toString();
      expect(proc.exitedDueToTimeout).toBe(false);
      expect(proc.exitCode).toBe(0);
      expect(stderr).toBe("");
      const combined = `${stdout}\n${stderr}`;
      for (const forbidden of [
        plantedSecret,
        realHome,
        linkedHome,
        realpathSync(realHome),
      ]) {
        expect(combined).not.toContain(forbidden);
      }

      const envelope = parseEnvelope(stdout);
      expect(envelope.commandIdentity).toBe("atuin-history.doctor");
      expect(envelope.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(envelope.exitCode).toBe(0);
      expect(envelope.data).toEqual({
        worst: "warn",
        checks: [
          {
            check: "installed",
            status: "ok",
            cause: "installed-ok",
          },
          {
            check: "pin",
            status: "ok",
            cause: "pin-matched",
            route: "installer",
          },
          {
            check: "version",
            status: "warn",
            cause: "latest-unknown",
            repair:
              "Check network connectivity or retry later to verify the latest Atuin release.",
          },
          {
            check: "shell-hook",
            status: "ok",
            cause: "shell-hook-ok",
          },
          {
            check: "filters",
            status: "ok",
            cause: "filters-ok",
          },
          {
            check: "database",
            status: "ok",
            cause: "database-fresh",
          },
          {
            check: "agent-read",
            status: "ok",
            cause: "agent-read-ok",
          },
        ],
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("bundle doctor refuses without --no-env-file", () => {
    const scratch = testFolder("skills-atuin-t4-bundle-noenv-");
    try {
      const proc = Bun.spawnSync(
        [process.execPath, bundlePath, "doctor", "--json"],
        {
          cwd: scratch,
          env: { PATH: "", HOME: scratch, TMPDIR: scratch },
          stdout: "pipe",
          stderr: "pipe",
          timeout: 10_000,
        },
      );
      expect(proc.exitedDueToTimeout).toBe(false);
      expect(proc.exitCode).toBe(3);
      const envelope = parseEnvelope(proc.stdout.toString());
      expect(envelope.commandIdentity).toBe("atuin-history.doctor");
      expect(envelope.causeCode).toBe(
        "DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED",
      );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
