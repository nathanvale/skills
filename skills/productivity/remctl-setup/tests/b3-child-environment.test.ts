import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  bundlePath,
  fakeRemctlScript,
  readSpawnLog,
  writeExecutable,
} from "./support/fake-remctl.ts";

describe("B3: child environment scrubbing through the bundled CLI", () => {
  test("bundle strips REMCTL_*, PYTHON*, and XDG_CONFIG_HOME, sets REMCTL_SKIP_ONBOARD=1 and PYTHONDONTWRITEBYTECODE=1, and spawns only --version and doctor --for-agent --json", () => {
    const home = testFolder("skills-remctl-t1-env-");
    try {
      const logFile = join(home, "env-spawn.log");
      const binDir = join(home, "bin");
      writeExecutable(join(binDir, "remctl"), fakeRemctlScript({ logFile }));

      const poisonedVars: Readonly<Record<string, string>> = {
        REMCTL_CAPABILITY_HOST: "1",
        REMCTL_CAPABILITY_HOST_SOCKET: join(home, "fake.sock"),
        REMCTL_CAPABILITY_HOST_ACTIVE: "1",
        REMCTL_STORE_DIR: join(home, "store"),
        REMCTL_CONFIG_DIR: join(home, "config"),
        REMCTL_HELPER_BIN: join(home, "helper"),
        PYTHONHOME: join(home, "pyhome"),
        PYTHONPATH: join(home, "pypath"),
        XDG_CONFIG_HOME: join(home, "xdg-config"),
      };

      const ran = Bun.spawnSync(
        [process.execPath, "--no-env-file", bundlePath, "doctor", "--json"],
        {
          cwd: home,
          env: {
            HOME: home,
            PATH: process.env.PATH ?? "",
            HTTPS_PROXY: "http://127.0.0.1:1",
            UNRELATED_SECRET_TOKEN: "do-not-log-secret",
            ...poisonedVars,
          },
          stdout: "pipe",
          stderr: "pipe",
          timeout: 15_000,
        },
      );

      expect({
        exitCode: ran.exitCode,
        stderr: ran.stderr.toString(),
      }).toEqual({
        exitCode: 0,
        stderr: "",
      });

      const spawns = readSpawnLog(logFile);
      expect(spawns.map((entry) => entry.args)).toEqual([
        ["--version"],
        ["doctor", "--for-agent", "--json"],
      ]);

      for (const spawn of spawns) {
        expect(spawn.env.REMCTL_SKIP_ONBOARD).toBe("1");
        expect(spawn.env.PYTHONDONTWRITEBYTECODE).toBe("1");
        expect(spawn.env.HOME).toBe(home);
        expect(spawn.env.HTTPS_PROXY).toBe("http://127.0.0.1:1");
        expect(spawn.env.UNRELATED_SECRET_TOKEN).toBeUndefined();
        for (const forbidden of Object.keys(poisonedVars)) {
          expect(spawn.env[forbidden]).toBeUndefined();
        }
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("fakeRemctlScript POSIX single-quotes process.execPath and readSpawnLog returns empty only on ENOENT", () => {
    const home = testFolder("skills-remctl-t1-fake-");
    try {
      const logFile = join(home, "spawn.log");
      const generated = fakeRemctlScript({ logFile });
      const quotedExec = `'${process.execPath.replaceAll("'", "'\"'\"'")}'`;
      expect(generated).toContain(`exec ${quotedExec} -e `);

      expect(readSpawnLog(join(home, "does-not-exist.log"))).toEqual([]);
      expect(() => readSpawnLog(home)).toThrow(/EISDIR|directory/i);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
