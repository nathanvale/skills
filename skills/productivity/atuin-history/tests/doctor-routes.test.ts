import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { testFolder } from "@repo/test-support";
import type { AtuinInstallRoute } from "../src/doctor/finding.ts";
import {
  extractDoctorData,
  runDoctorInProcess,
  startReleaseServer,
  writeFakeVersionAtuin,
} from "./support/doctor-harness.ts";

describe("A7: doctor installed and route-neutral pin checks", () => {
  test("classifies all five routes behind a symlink, ok on equal pin, warns with exact route repair on older or newer pin", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-routes-");
    try {
      const home = join(scratch, "home");
      const customBrew = join(scratch, "opt-homebrew");
      const managedConfig = join(home, ".config", "mise", "config.toml");
      mkdirSync(dirname(managedConfig), { recursive: true });
      writeFileSync(managedConfig, "", "utf8");

      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const routeSpecs: readonly {
        readonly route: AtuinInstallRoute;
        readonly realBinary: string;
        readonly extraEnv: Readonly<Record<string, string>>;
        readonly expectedRepairFragment: string;
        readonly forbiddenRepairFragment?: string;
      }[] = [
        {
          route: "installer",
          realBinary: join(home, ".atuin", "bin", "atuin"),
          extraEnv: {},
          expectedRepairFragment: "atuin update --version 18.26.0",
        },
        {
          route: "mise-managed",
          realBinary: join(
            home,
            ".local",
            "share",
            "mise",
            "installs",
            "atuin",
            "18.26.0",
            "atuin",
          ),
          extraEnv: { MISE_GLOBAL_CONFIG_FILE: managedConfig },
          expectedRepairFragment: "~/.config/mise/config.toml",
          forbiddenRepairFragment: "mise use -g",
        },
        {
          route: "mise",
          realBinary: join(
            home,
            ".local",
            "share",
            "mise",
            "installs",
            "atuin",
            "18.26.0",
            "atuin",
          ),
          extraEnv: {},
          expectedRepairFragment: "mise use -g atuin@18.26.0",
          forbiddenRepairFragment: "Install mise",
        },
        {
          route: "homebrew",
          realBinary: join(customBrew, "Cellar", "atuin", "18.26.0", "atuin"),
          extraEnv: { HOMEBREW_PREFIX: customBrew },
          expectedRepairFragment: "brew upgrade atuin",
        },
        {
          route: "other",
          realBinary: join(scratch, "standalone", "bin", "atuin"),
          extraEnv: {},
          expectedRepairFragment:
            "Install mise, then run: mise use -g atuin@18.26.0",
        },
      ];

      for (const spec of routeSpecs) {
        const linkDir = join(scratch, `symlink-bin-${spec.route}`);
        mkdirSync(linkDir, { recursive: true });
        writeFakeVersionAtuin(spec.realBinary, {
          stdout: "atuin 18.26.0 (NO_GIT)\n",
        });
        const symlinkPath = join(linkDir, "atuin");
        rmSync(symlinkPath, { force: true });
        symlinkSync(spec.realBinary, symlinkPath);

        const okRun = await runDoctorInProcess({
          env: { HOME: home, PATH: linkDir, ...spec.extraEnv },
          cwd: scratch,
          pinFile,
          latestReleaseUrl: server.url,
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

        writeFakeVersionAtuin(spec.realBinary, {
          stdout: "atuin 18.27.0 (NO_GIT)\n",
        });
        const newerRun = await runDoctorInProcess({
          env: { HOME: home, PATH: linkDir, ...spec.extraEnv },
          cwd: scratch,
          pinFile,
          latestReleaseUrl: server.url,
        });
        const newerData = extractDoctorData(newerRun.data);
        expect(newerData.worst).toBe("warn");
        const pinFinding = newerData.checks[1];
        expect(pinFinding?.check).toBe("pin");
        expect(pinFinding?.status).toBe("warn");
        expect(pinFinding?.cause).toBe("pin-mismatch");
        expect(pinFinding?.route).toBe(spec.route);
        expect(pinFinding?.repair).toContain(spec.expectedRepairFragment);
        if (spec.forbiddenRepairFragment !== undefined) {
          expect(pinFinding?.repair).not.toContain(
            spec.forbiddenRepairFragment,
          );
        }

        const higherPinFile = join(scratch, `higher-${spec.route}.toml`);
        writeFileSync(higherPinFile, '[tools]\natuin = "18.28.0"\n', "utf8");
        const olderInstalledRun = await runDoctorInProcess({
          env: { HOME: home, PATH: linkDir, ...spec.extraEnv },
          cwd: scratch,
          pinFile: higherPinFile,
          latestReleaseUrl: server.url,
        });
        const olderData = extractDoctorData(olderInstalledRun.data);
        expect(olderData.checks[1]?.status).toBe("warn");
        expect(olderData.checks[1]?.cause).toBe("pin-mismatch");
        expect(olderData.checks[1]?.route).toBe(spec.route);
        expect(olderData.checks[1]?.repair).toContain(
          spec.expectedRepairFragment.replace("18.26.0", "18.28.0"),
        );
        if (spec.forbiddenRepairFragment !== undefined) {
          expect(olderData.checks[1]?.repair).not.toContain(
            spec.forbiddenRepairFragment,
          );
        }
      }
    } finally {
      server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("installed fails at 18.25.9 with route repair and skips pin without spawning", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-old-");
    try {
      const home = join(scratch, "home");
      const miseBin = join(
        home,
        ".local",
        "share",
        "mise",
        "installs",
        "atuin",
        "18.25.9",
        "atuin",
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
      expect(data.checks[0]?.check).toBe("installed");
      expect(data.checks[0]?.status).toBe("fail");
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
      server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("installed version-too-old clamps repair target pin to minimum 18.26.0 when pinFile is older", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-old-clamp-");
    try {
      const home = join(scratch, "home");
      const miseBin = join(
        home,
        ".local",
        "share",
        "mise",
        "installs",
        "atuin",
        "18.25.9",
        "atuin",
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
      server.stop();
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
      server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("pin fails on missing, unreadable, malformed, and table-form mise.toml", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t4-pins-");
    try {
      const home = join(scratch, "home");
      const binDir = join(scratch, "bin");
      writeFakeVersionAtuin(join(binDir, "atuin"), {
        stdout: "atuin 18.26.0\n",
      });

      const missingPin = join(scratch, "does-not-exist.toml");
      const missingRun = await runDoctorInProcess({
        env: { HOME: home, PATH: binDir },
        cwd: scratch,
        pinFile: missingPin,
        latestReleaseUrl: server.url,
      });
      expect(extractDoctorData(missingRun.data).checks[1]?.cause).toBe(
        "pin-missing",
      );
      expect(extractDoctorData(missingRun.data).checks[1]?.status).toBe("fail");

      const unreadableDir = join(scratch, "pin-as-directory");
      mkdirSync(unreadableDir, { recursive: true });
      const unreadableRun = await runDoctorInProcess({
        env: { HOME: home, PATH: binDir },
        cwd: scratch,
        pinFile: unreadableDir,
        latestReleaseUrl: server.url,
      });
      expect(extractDoctorData(unreadableRun.data).checks[1]?.cause).toBe(
        "pin-unreadable",
      );
      expect(extractDoctorData(unreadableRun.data).checks[1]?.status).toBe(
        "fail",
      );

      for (const [label, body] of [
        ["syntax", "[tools\natuin = 18"],
        ["table-form", '[tools.atuin]\nversion = "18.26.0"\n'],
        ["non-version", '[tools]\natuin = "latest"\n'],
        ["oversized", `[tools]\natuin = "18.26.0"\n# ${"x".repeat(16_400)}\n`],
      ] as const) {
        const badPin = join(scratch, `${label}.toml`);
        writeFileSync(badPin, body, "utf8");
        const badRun = await runDoctorInProcess({
          env: { HOME: home, PATH: binDir },
          cwd: scratch,
          pinFile: badPin,
          latestReleaseUrl: server.url,
        });
        const badData = extractDoctorData(badRun.data);
        expect(badData.checks[1]?.status).toBe("fail");
        expect(badData.checks[1]?.cause).toBe("pin-malformed");
      }
    } finally {
      server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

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
      server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
