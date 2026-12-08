import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { testFolder } from "@repo/test-support";
import type { AtuinInstallRoute } from "../src/doctor/finding.ts";
import {
  extractDoctorData,
  runDoctorInProcess,
  startReleaseServer,
  writeFakeDoctorAtuin,
  writeFakeVersionAtuin,
} from "./support/doctor-harness.ts";

type RouteCase = {
  readonly route: AtuinInstallRoute;
  readonly binaryRelPath: string;
  readonly useCustomBrew?: boolean;
  readonly useManagedConfig?: boolean;
  readonly expectedRepairFragment: string;
  readonly forbiddenRepairFragment?: string;
};

const FIXED_NOW_ISO = "2026-12-08T12:00:00.000Z";
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO);
const MISE_BIN_REL = join(
  "user-home/.local/share/mise/installs/atuin/18.26.0/atuin",
);

const ROUTE_CASES: readonly RouteCase[] = [
  {
    route: "installer",
    binaryRelPath: join("user-home", ".atuin", "bin", "atuin"),
    expectedRepairFragment: "atuin update --version 18.26.0",
  },
  {
    route: "mise-managed",
    binaryRelPath: MISE_BIN_REL,
    useManagedConfig: true,
    expectedRepairFragment: "~/.config/mise/config.toml",
    forbiddenRepairFragment: "mise use -g",
  },
  {
    route: "mise",
    binaryRelPath: MISE_BIN_REL,
    expectedRepairFragment: "mise use -g atuin@18.26.0",
    forbiddenRepairFragment: "Install mise",
  },
  {
    route: "homebrew",
    binaryRelPath: join("opt-homebrew", "Cellar", "atuin", "18.26.0", "atuin"),
    useCustomBrew: true,
    expectedRepairFragment: "brew upgrade atuin",
  },
  {
    route: "other",
    binaryRelPath: join("standalone", "bin", "atuin"),
    expectedRepairFragment: "Install mise, then run: mise use -g atuin@18.26.0",
  },
];

const MALFORMED_PIN_CASES: readonly {
  readonly label: string;
  readonly body: string;
}[] = [
  { label: "syntax", body: "[tools\natuin = 18" },
  { label: "table-form", body: '[tools.atuin]\nversion = "18.26.0"\n' },
  { label: "non-version", body: '[tools]\natuin = "latest"\n' },
  {
    label: "oversized",
    body: `[tools]\natuin = "18.26.0"\n# ${"x".repeat(16_400)}\n`,
  },
];

describe("A7: doctor installed and route-neutral pin checks", () => {
  test.each(ROUTE_CASES)(
    "classifies $route route behind a symlink and renders route-specific repair for both pin directions",
    async (spec) => {
      const server = startReleaseServer(() =>
        Response.json({ tag_name: "v18.26.0" }),
      );
      const scratch = testFolder(`skills-atuin-t4-route-${spec.route}-`);
      try {
        const home = join(scratch, "user-home");
        const customBrew = join(scratch, "opt-homebrew");
        const managedConfig = join(home, ".config", "mise", "config.toml");
        mkdirSync(dirname(managedConfig), { recursive: true });
        writeFileSync(managedConfig, "", "utf8");
        writeFileSync(
          join(home, ".zshrc"),
          'eval "$(atuin init zsh)"\n',
          "utf8",
        );
        const dbPath = join(home, ".local", "share", "atuin", "history.db");
        mkdirSync(dirname(dbPath), { recursive: true });
        writeFileSync(dbPath, "sqlite", "utf8");
        const dbMtime = new Date(FIXED_NOW_MS - 60_000);
        utimesSync(dbPath, dbMtime, dbMtime);

        const pinFile = join(scratch, "mise.toml");
        writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

        const realBinary = join(scratch, spec.binaryRelPath);
        const linkDir = join(scratch, "symlink-bin");
        mkdirSync(linkDir, { recursive: true });
        writeFakeDoctorAtuin(realBinary, {
          version: { stdout: "atuin 18.26.0 (NO_GIT)\n" },
          info: { stdout: `client db path: "${dbPath}"\n` },
        });
        const symlinkPath = join(linkDir, "atuin");
        symlinkSync(realBinary, symlinkPath);

        const extraEnv: Record<string, string> = { SHELL: "/bin/zsh" };
        if (spec.useManagedConfig === true) {
          extraEnv.MISE_GLOBAL_CONFIG_FILE = managedConfig;
        }
        if (spec.useCustomBrew === true) {
          extraEnv.HOMEBREW_PREFIX = customBrew;
        }

        const okRun = await runDoctorInProcess({
          env: { HOME: home, PATH: linkDir, ...extraEnv },
          cwd: scratch,
          pinFile,
          latestReleaseUrl: server.url,
          now: () => new Date(FIXED_NOW_ISO),
        });
        expect(okRun.exitCode).toBe(0);
        expect(okRun.causeCode).toBe("SUCCESS_UNCHANGED");
        const okData = extractDoctorData(okRun.data);
        expect(okData.worst).toBe("ok");
        expect(okData.checks[1]).toEqual({
          check: "pin",
          status: "ok",
          cause: "pin-matched",
          route: spec.route,
        });

        writeFakeDoctorAtuin(realBinary, {
          version: { stdout: "atuin 18.27.0 (NO_GIT)\n" },
          info: { stdout: `client db path: "${dbPath}"\n` },
        });
        const newerRun = await runDoctorInProcess({
          env: { HOME: home, PATH: linkDir, ...extraEnv },
          cwd: scratch,
          pinFile,
          latestReleaseUrl: server.url,
          now: () => new Date(FIXED_NOW_ISO),
        });
        const newerData = extractDoctorData(newerRun.data);
        expect(newerData.worst).toBe("warn");
        const pinFinding = newerData.checks[1];
        expect(pinFinding?.check).toBe("pin");
        expect(pinFinding?.status).toBe("warn");
        expect(pinFinding?.cause).toBe("pin-mismatch");
        expect(pinFinding?.route).toBe(spec.route);
        expect(pinFinding?.repair).toContain(spec.expectedRepairFragment);
        expect(pinFinding?.repair).toContain("18.26.0");
        if (spec.forbiddenRepairFragment !== undefined) {
          expect(pinFinding?.repair).not.toContain(
            spec.forbiddenRepairFragment,
          );
        }

        const higherPinFile = join(scratch, "higher.toml");
        writeFileSync(higherPinFile, '[tools]\natuin = "18.28.0"\n', "utf8");
        const olderInstalledRun = await runDoctorInProcess({
          env: { HOME: home, PATH: linkDir, ...extraEnv },
          cwd: scratch,
          pinFile: higherPinFile,
          latestReleaseUrl: server.url,
          now: () => new Date(FIXED_NOW_ISO),
        });
        const olderData = extractDoctorData(olderInstalledRun.data);
        expect(olderData.checks[1]?.status).toBe("warn");
        expect(olderData.checks[1]?.cause).toBe("pin-mismatch");
        expect(olderData.checks[1]?.route).toBe(spec.route);
        expect(olderData.checks[1]?.repair).toContain(
          spec.expectedRepairFragment.replace("18.26.0", "18.28.0"),
        );
        expect(olderData.checks[1]?.repair).toContain("18.28.0");
        if (spec.forbiddenRepairFragment !== undefined) {
          expect(olderData.checks[1]?.repair).not.toContain(
            spec.forbiddenRepairFragment,
          );
        }
      } finally {
        await server.stop();
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  );

  test("classifies binary inside custom MISE_DATA_DIR as mise or mise-managed", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-custom-mise-data-");
    try {
      const home = join(scratch, "user-home");
      const customMiseDataDir = join(scratch, "custom-mise-data");
      const miseBin = join(customMiseDataDir, "installs/atuin/18.26.0/atuin");
      writeFakeVersionAtuin(miseBin, { stdout: "atuin 18.26.0 (NO_GIT)\n" });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const miseRun = await runDoctorInProcess({
        env: {
          HOME: home,
          PATH: dirname(miseBin),
          MISE_DATA_DIR: customMiseDataDir,
        },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });
      expect(extractDoctorData(miseRun.data).checks[1]).toEqual({
        check: "pin",
        status: "ok",
        cause: "pin-matched",
        route: "mise",
      });

      const managedConfig = join(home, ".config", "mise", "config.toml");
      mkdirSync(dirname(managedConfig), { recursive: true });
      writeFileSync(managedConfig, "", "utf8");
      const managedRun = await runDoctorInProcess({
        env: {
          HOME: home,
          PATH: dirname(miseBin),
          MISE_DATA_DIR: customMiseDataDir,
          MISE_GLOBAL_CONFIG_FILE: managedConfig,
        },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });
      expect(extractDoctorData(managedRun.data).checks[1]).toEqual({
        check: "pin",
        status: "ok",
        cause: "pin-matched",
        route: "mise-managed",
      });
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("installed fails at 18.25.9 with route repair using loaded pin and skips pin without spawning", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-old-");
    try {
      const home = join(scratch, "user-home");
      const miseBin = join(
        home,
        ".local/share/mise/installs/atuin/18.25.9/atuin",
      );
      writeFakeVersionAtuin(miseBin, { stdout: "atuin 18.25.9 (NO_GIT)\n" });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.27.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: home, PATH: dirname(miseBin) },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });
      expect(run.exitCode).toBe(0);
      const data = extractDoctorData(run.data);
      expect(data.worst).toBe("fail");
      expect(data.checks[0]?.cause).toBe("version-too-old");
      expect(data.checks[0]?.repair).toContain("mise use -g atuin@18.27.0");
      expect(data.checks[1]).toEqual({
        check: "pin",
        status: "skipped",
        cause: "installed-failed",
      });
      expect(data.checks[2]).toEqual({
        check: "version",
        status: "ok",
        cause: "up-to-date",
      });
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("installed version-too-old clamps repair target pin to minimum 18.26.0 when pinFile is older", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-old-clamp-");
    try {
      const home = join(scratch, "user-home");
      const miseBin = join(
        home,
        ".local/share/mise/installs/atuin/18.25.9/atuin",
      );
      writeFakeVersionAtuin(miseBin, { stdout: "atuin 18.25.9 (NO_GIT)\n" });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.25.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: home, PATH: dirname(miseBin) },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });
      expect(run.exitCode).toBe(0);
      const data = extractDoctorData(run.data);
      expect(data.checks[0]?.status).toBe("fail");
      expect(data.checks[0]?.cause).toBe("version-too-old");
      expect(data.checks[0]?.repair).toContain("mise use -g atuin@18.26.0");
      expect(data.checks[0]?.repair).not.toContain("18.25.0");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("installed fails when atuin is missing or its path contains =", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-missing-");
    try {
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const missingRun = await runDoctorInProcess({
        env: { HOME: scratch, PATH: "" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });
      const missingData = extractDoctorData(missingRun.data);
      expect(missingData.worst).toBe("fail");
      expect(missingData.checks[0]?.cause).toBe("atuin-not-found");
      expect(missingData.checks[1]).toEqual({
        check: "pin",
        status: "skipped",
        cause: "installed-failed",
      });

      const equalsDir = join(scratch, "bin=bad");
      writeFakeVersionAtuin(join(equalsDir, "atuin"), {
        stdout: "atuin 18.26.0\n",
      });
      const equalsRun = await runDoctorInProcess({
        env: { HOME: scratch, PATH: equalsDir },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });
      expect(extractDoctorData(equalsRun.data).checks[0]?.cause).toBe(
        "atuin-not-found",
      );
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("pin fails with pin-missing when mise.toml does not exist", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-pin-missing-");
    try {
      const binDir = join(scratch, "bin");
      writeFakeVersionAtuin(join(binDir, "atuin"), {
        stdout: "atuin 18.26.0\n",
      });
      const run = await runDoctorInProcess({
        env: { HOME: join(scratch, "user-home"), PATH: binDir },
        cwd: scratch,
        pinFile: join(scratch, "does-not-exist.toml"),
        latestReleaseUrl: server.url,
      });
      const data = extractDoctorData(run.data);
      expect(data.checks[1]?.status).toBe("fail");
      expect(data.checks[1]?.cause).toBe("pin-missing");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("pin fails with pin-unreadable when pinFile is a directory", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-pin-unreadable-");
    try {
      const binDir = join(scratch, "bin");
      writeFakeVersionAtuin(join(binDir, "atuin"), {
        stdout: "atuin 18.26.0\n",
      });
      const unreadableDir = join(scratch, "pin-as-directory");
      mkdirSync(unreadableDir, { recursive: true });
      const run = await runDoctorInProcess({
        env: { HOME: join(scratch, "user-home"), PATH: binDir },
        cwd: scratch,
        pinFile: unreadableDir,
        latestReleaseUrl: server.url,
      });
      const data = extractDoctorData(run.data);
      expect(data.checks[1]?.status).toBe("fail");
      expect(data.checks[1]?.cause).toBe("pin-unreadable");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test.each(MALFORMED_PIN_CASES)(
    "pin fails with pin-malformed for $label mise.toml",
    async ({ label, body }) => {
      const server = startReleaseServer(() =>
        Response.json({ tag_name: "v18.26.0" }),
      );
      const scratch = testFolder(`skills-atuin-t4-pin-${label}-`);
      try {
        const binDir = join(scratch, "bin");
        writeFakeVersionAtuin(join(binDir, "atuin"), {
          stdout: "atuin 18.26.0\n",
        });
        const badPin = join(scratch, `${label}.toml`);
        writeFileSync(badPin, body, "utf8");
        const run = await runDoctorInProcess({
          env: { HOME: join(scratch, "user-home"), PATH: binDir },
          cwd: scratch,
          pinFile: badPin,
          latestReleaseUrl: server.url,
        });
        const data = extractDoctorData(run.data);
        expect(data.checks[1]?.status).toBe("fail");
        expect(data.checks[1]?.cause).toBe("pin-malformed");
      } finally {
        await server.stop();
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  );

  test("resolves relative pinFile and HOME against injected cwd rather than process.cwd()", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.27.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-cwd-");
    try {
      const realHome = join(scratch, "user-home");
      const binDir = join(realHome, ".atuin", "bin");
      writeFakeVersionAtuin(join(binDir, "atuin"), {
        stdout: "atuin 18.26.0 (NO_GIT)\n",
      });
      const nestedPin = join(realHome, "skill", "mise.toml");
      mkdirSync(dirname(nestedPin), { recursive: true });
      writeFileSync(nestedPin, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: "./user-home", PATH: binDir },
        cwd: scratch,
        pinFile: "./user-home/skill/mise.toml",
        latestReleaseUrl: server.url,
      });

      expect(run.exitCode).toBe(0);
      const data = extractDoctorData(run.data);
      expect(data.checks[1]).toEqual({
        check: "pin",
        status: "ok",
        cause: "pin-matched",
        route: "installer",
      });
      expect(data.checks[2]?.status).toBe("warn");
      expect(data.checks[2]?.cause).toBe("update-available");
      expect(data.checks[2]?.repair).toContain("~/skill/mise.toml");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
