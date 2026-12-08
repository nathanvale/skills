import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { testFolder } from "@repo/test-support";
import { createRemctlSetupCli } from "../src/cli.ts";
import {
  buildEnvWrapperArgs,
  parseRemctlVersion,
  resolveRemctlExecutable,
} from "../src/doctor/rules.ts";
import { runDoctor } from "../src/doctor/run.ts";
import {
  bundlePath,
  fakeRemctlScript,
  readFixture,
  readSpawnLog,
  runDoctorInProcess,
  writeExecutable,
  writeNonExecutable,
} from "./support/fake-remctl.ts";

describe("B1: --no-env-file refusal, executable lookup, and identity", () => {
  test("factory run without --no-env-file refuses no-env-file-required with no spawn", async () => {
    const home = testFolder("skills-remctl-t1-noenv-");
    try {
      const logFile = join(home, "spawn.log");
      writeExecutable(
        join(home, "bin", "remctl"),
        fakeRemctlScript({ logFile }),
      );
      const res = await runDoctorInProcess({
        env: { HOME: home, PATH: "" },
        execArgv: [],
      });
      expect(res.exitCode).toBe(3);
      expect(res.outcome).toBe("refused");
      expect(res.causeCode).toBe("DOMAIN_REMCTL_SETUP_NO_ENV_FILE_REQUIRED");
      expect(res.data).toMatchObject({ cause: "no-env-file-required" });
      expect(res.repairAction).toContain("--no-env-file");
      expect(readSpawnLog(logFile)).toEqual([]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("bundle run without --no-env-file from a folder holding a .env refuses before any spawn", () => {
    const work = testFolder("skills-remctl-t1-dotenv-");
    try {
      const logFile = join(work, "spawn.log");
      const binDir = join(work, "bin");
      writeExecutable(join(binDir, "remctl"), fakeRemctlScript({ logFile }));
      writeFileSync(
        join(work, ".env"),
        `REMCTL_BIN_DIR=${binDir}\nREMCTL_STORE_DIR=${work}/poison\n`,
        "utf8",
      );
      expect(existsSync(bundlePath)).toBe(true);
      const ran = Bun.spawnSync(
        [process.execPath, bundlePath, "doctor", "--json"],
        {
          cwd: work,
          env: {
            HOME: work,
            PATH: process.env.PATH ?? "",
          },
          stdout: "pipe",
          stderr: "pipe",
          timeout: 15_000,
        },
      );
      expect(ran.exitCode).toBe(3);
      expect(ran.stderr.toString()).toBe("");
      const envelope: unknown = JSON.parse(ran.stdout.toString());
      expect(envelope).toMatchObject({
        result: {
          causeCode: "DOMAIN_REMCTL_SETUP_NO_ENV_FILE_REQUIRED",
          outcome: "refused",
          data: { cause: "no-env-file-required" },
        },
      });
      expect(readSpawnLog(logFile)).toEqual([]);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });

  test("missing executable fails installed, skips later checks, and spawns nothing", async () => {
    const home = testFolder("skills-remctl-t1-missing-");
    try {
      const res = await runDoctorInProcess({
        env: { HOME: home, PATH: join(home, "empty-path") },
        execArgv: ["--no-env-file"],
      });
      expect(res.exitCode).toBe(0);
      expect(res.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(res.data).toMatchObject({
        worst: "fail",
        checks: [
          {
            check: "installed",
            status: "fail",
            cause: "not-installed",
          },
          {
            check: "identity",
            status: "skipped",
            cause: null,
            repair: null,
          },
          {
            check: "version",
            status: "skipped",
            cause: null,
            repair: null,
          },
          {
            check: "ready",
            status: "skipped",
            cause: null,
            repair: null,
          },
        ],
      });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("identity passes bare 2.8.0, fails Kerberos remctl 3.18 with not-remctl, and fails python3 shebang exit 1 with client-python-failed", async () => {
    expect(parseRemctlVersion(readFixture("version.stdout"))).toBe("2.8.0");
    expect(parseRemctlVersion("remctl 3.18\n")).toBeNull();
    expect(parseRemctlVersion("")).toBeNull();

    const home = testFolder("skills-remctl-t1-identity-");
    try {
      const okLog = join(home, "ok.log");
      writeExecutable(
        join(home, "ok-bin", "remctl"),
        fakeRemctlScript({ logFile: okLog }),
      );
      const okRes = await runDoctorInProcess({
        env: {
          HOME: home,
          REMCTL_BIN_DIR: join(home, "ok-bin"),
          PATH: "",
        },
        execArgv: ["--no-env-file"],
      });
      expect(okRes.data).toMatchObject({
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

      const kerbLog = join(home, "kerb.log");
      writeExecutable(
        join(home, "kerb-bin", "remctl"),
        fakeRemctlScript({
          logFile: kerbLog,
          versionStdout: "remctl 3.18\n",
          versionExitCode: 0,
        }),
      );
      const kerbRes = await runDoctorInProcess({
        env: {
          HOME: home,
          REMCTL_BIN_DIR: join(home, "kerb-bin"),
          PATH: "",
        },
        execArgv: ["--no-env-file"],
      });
      expect(kerbRes.data).toMatchObject({
        worst: "fail",
        checks: [
          { check: "installed", status: "ok", cause: null, repair: null },
          { check: "identity", status: "fail", cause: "not-remctl" },
          { check: "version", status: "skipped", cause: null, repair: null },
          { check: "ready", status: "skipped", cause: null, repair: null },
        ],
      });
      expect(readSpawnLog(kerbLog).map((entry) => entry.args)).toEqual([
        ["--version"],
      ]);

      const exitOneLog = join(home, "exit1.log");
      writeExecutable(
        join(home, "exit1-bin", "remctl"),
        fakeRemctlScript({
          logFile: exitOneLog,
          versionStdout: "2.8.0\n",
          versionExitCode: 1,
        }),
      );
      const exitOneRes = await runDoctorInProcess({
        env: {
          HOME: home,
          REMCTL_BIN_DIR: join(home, "exit1-bin"),
          PATH: "",
        },
        execArgv: ["--no-env-file"],
      });
      expect(exitOneRes.data).toMatchObject({
        worst: "fail",
        checks: [
          { check: "installed", status: "ok", cause: null, repair: null },
          { check: "identity", status: "fail", cause: "not-remctl" },
          { check: "version", status: "skipped", cause: null, repair: null },
          { check: "ready", status: "skipped", cause: null, repair: null },
        ],
      });

      const pyBin = join(home, "py-bin", "remctl");
      writeExecutable(
        pyBin,
        "#!/usr/bin/env python3\nimport sys\nsys.exit(1)\n",
      );
      const pyRes = await runDoctorInProcess({
        env: {
          HOME: home,
          REMCTL_BIN_DIR: join(home, "py-bin"),
          PATH: "",
        },
        execArgv: ["--no-env-file"],
      });
      expect(pyRes.data).toMatchObject({
        worst: "fail",
        checks: [
          { check: "installed", status: "ok", cause: null, repair: null },
          { check: "identity", status: "fail", cause: "client-python-failed" },
          { check: "version", status: "skipped", cause: null, repair: null },
          { check: "ready", status: "skipped", cause: null, repair: null },
        ],
      });

      const truncLog = join(home, "trunc.log");
      const truncBin = join(home, "trunc-bin", "remctl");
      writeExecutable(
        truncBin,
        fakeRemctlScript({
          logFile: truncLog,
          versionStdout: "2.8.0",
          versionPadBytes: 1_100_000,
          versionExitCode: 0,
        }),
      );
      const directTrunc = Bun.spawnSync([truncBin, "--version"], {
        stdout: "pipe",
        stderr: "pipe",
        timeout: 15_000,
      });
      expect(directTrunc.exitCode).toBe(0);
      expect(directTrunc.stdout.byteLength).toBeGreaterThan(1_048_576);
      const truncRes = await runDoctorInProcess({
        env: {
          HOME: home,
          REMCTL_BIN_DIR: join(home, "trunc-bin"),
          PATH: "",
        },
        execArgv: ["--no-env-file"],
      });
      expect(truncRes.data).toMatchObject({
        worst: "fail",
        checks: [
          { check: "installed", status: "ok", cause: null, repair: null },
          { check: "identity", status: "fail", cause: "not-remctl" },
          { check: "version", status: "skipped", cause: null, repair: null },
          { check: "ready", status: "skipped", cause: null, repair: null },
        ],
      });
      expect(readSpawnLog(truncLog).map((entry) => entry.args)).toEqual([
        ["--version"],
        ["--version"],
      ]);

      const envPath = ["", "usr", "bin", "env"].join("/");
      const stubCli = createRemctlSetupCli({
        env: { HOME: home, REMCTL_BIN_DIR: join(home, "ok-bin"), PATH: "" },
        execArgv: ["--no-env-file"],
        latestReleaseUrl: "http://127.0.0.1:1/releases/latest",
        deadlines: {
          version: 3_000,
          doctor: 2_500,
          lookup: 500,
          shutdown: 500,
        },
      });
      const missingDetailsRes = await runDoctor({
        env: { HOME: home, REMCTL_BIN_DIR: join(home, "ok-bin"), PATH: "" },
        latestReleaseUrl: "http://127.0.0.1:1/releases/latest",
        deadlines: {
          version: 3_000,
          doctor: 2_500,
          lookup: 500,
          shutdown: 500,
        },
        envProgram: stubCli.contract.boundary.path(envPath),
        signal: new AbortController().signal,
        programs: {
          inspect: () =>
            Promise.resolve({
              stdout: "2.8.0\n",
              stderr: "",
              exitCode: 0,
              terminationConfirmed: true,
              outputTruncated: false,
            }),
        },
      });
      expect(missingDetailsRes).toMatchObject({
        worst: "fail",
        checks: [
          { check: "installed", status: "ok", cause: null, repair: null },
          { check: "identity", status: "fail", cause: "check-crashed" },
          { check: "version", status: "skipped", cause: null, repair: null },
          { check: "ready", status: "skipped", cause: null, repair: null },
        ],
      });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("lookup order picks REMCTL_BIN_DIR > ~/bin > ~/.local/bin > PATH, skips relative, non-executable, and '=' paths, and spawns symlink by link path", async () => {
    const home = testFolder("skills-remctl-t1-lookup-");
    try {
      const binDirCustom = join(home, "custom-bin");
      const homeBin = join(home, "bin");
      const localBin = join(home, ".local", "bin");
      const pathBin = join(home, "path-bin");
      const eqBin = join(home, "dir=bad");
      const nonExecBin = join(home, "non-exec");
      const relBin = join(home, "rel-bin");
      const relBinPath = relative(process.cwd(), relBin);
      expect(isAbsolute(relBinPath)).toBe(false);
      const realTargetDir = join(home, "store", "client");
      const logFile = join(home, "symlink-spawn.log");

      writeExecutable(join(binDirCustom, "remctl"), "#!/bin/sh\necho 2.8.0\n");
      writeExecutable(
        join(realTargetDir, "remctl-client"),
        fakeRemctlScript({ logFile }),
      );
      mkdirSync(homeBin, { recursive: true });
      symlinkSync(
        join(realTargetDir, "remctl-client"),
        join(homeBin, "remctl"),
      );
      writeExecutable(join(localBin, "remctl"), "#!/bin/sh\necho 2.8.0\n");
      writeExecutable(join(pathBin, "remctl"), "#!/bin/sh\necho 2.8.0\n");
      writeExecutable(join(eqBin, "remctl"), "#!/bin/sh\necho 2.8.0\n");
      writeExecutable(join(relBin, "remctl"), "#!/bin/sh\necho 2.8.0\n");
      writeNonExecutable(join(nonExecBin, "remctl"), "#!/bin/sh\necho 2.8.0\n");

      expect(
        resolveRemctlExecutable({
          HOME: home,
          REMCTL_BIN_DIR: binDirCustom,
          PATH: pathBin,
        }),
      ).toBe(join(binDirCustom, "remctl"));

      expect(
        resolveRemctlExecutable({
          HOME: home,
          REMCTL_BIN_DIR: "",
          PATH: pathBin,
        }),
      ).toBe(join(homeBin, "remctl"));

      expect(
        resolveRemctlExecutable({
          HOME: home,
          REMCTL_BIN_DIR: relBinPath,
          PATH: pathBin,
        }),
      ).toBe(join(homeBin, "remctl"));

      expect(
        resolveRemctlExecutable({
          HOME: home,
          REMCTL_BIN_DIR: `${join(home, "nonexistent")}:${relBinPath}`,
          PATH: pathBin,
        }),
      ).toBe(join(homeBin, "remctl"));

      expect(
        resolveRemctlExecutable({
          HOME: `${join(home, "nonexistent")}:${binDirCustom}`,
          PATH: pathBin,
        }),
      ).toBe(join(pathBin, "remctl"));

      expect(
        buildEnvWrapperArgs(
          { HOME: home, REMCTL_FOO: "1" },
          join(homeBin, "remctl"),
          ["--version"],
        ),
      ).toEqual([
        "-u",
        "REMCTL_FOO",
        "-u",
        "XDG_CONFIG_HOME",
        "REMCTL_SKIP_ONBOARD=1",
        "PYTHONDONTWRITEBYTECODE=1",
        join(homeBin, "remctl"),
        "--version",
      ]);

      expect(
        resolveRemctlExecutable({
          HOME: home,
          REMCTL_BIN_DIR: eqBin,
          PATH: pathBin,
        }),
      ).toBe(join(homeBin, "remctl"));

      expect(
        resolveRemctlExecutable({
          HOME: home,
          REMCTL_BIN_DIR: nonExecBin,
          PATH: pathBin,
        }),
      ).toBe(join(homeBin, "remctl"));

      const homeNoBin = join(home, "no-home-bin");
      mkdirSync(join(homeNoBin, ".local", "bin"), { recursive: true });
      writeExecutable(
        join(homeNoBin, ".local", "bin", "remctl"),
        "#!/bin/sh\necho 2.8.0\n",
      );
      expect(
        resolveRemctlExecutable({
          HOME: homeNoBin,
          PATH: pathBin,
        }),
      ).toBe(join(homeNoBin, ".local", "bin", "remctl"));

      const homeEmpty = join(home, "empty-home");
      mkdirSync(homeEmpty, { recursive: true });
      expect(
        resolveRemctlExecutable({
          HOME: homeEmpty,
          PATH: `${relBinPath}:${eqBin}:${nonExecBin}:${pathBin}`,
        }),
      ).toBe(join(pathBin, "remctl"));

      const linkRes = await runDoctorInProcess({
        env: { HOME: home, PATH: "" },
        execArgv: ["--no-env-file"],
      });
      expect(linkRes.data).toMatchObject({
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
      const spawns = readSpawnLog(logFile);
      expect(spawns.length).toBe(2);
      expect(spawns[0]?.argv0).toBe(join(homeBin, "remctl"));
      expect(spawns[1]?.argv0).toBe(join(homeBin, "remctl"));
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
