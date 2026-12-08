import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  extractDoctorData,
  runDoctorInProcess,
  startReleaseServer,
  writeFakeDoctorAtuin,
} from "./support/doctor-harness.ts";

const FIXED_NOW_ISO = "2026-12-08T12:00:00.000Z";
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO);

function withEnvOnPath(binDir: string): string {
  const envExe = Bun.which("env");
  const envDir = envExe !== null ? dirname(envExe) : "";
  return envDir !== "" ? `${binDir}:${envDir}` : binDir;
}

describe("A9: doctor full report, mixed statuses, and missing HOME", () => {
  test("missing atuin produces full checks array with repair and four skipped checks", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-skipped-");
    try {
      const home = join(scratch, "user-home");
      mkdirSync(home, { recursive: true });
      writeFileSync(join(home, ".zshrc"), 'eval "$(atuin init zsh)"\n', "utf8");
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: home, PATH: "", SHELL: "/bin/zsh" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        now: () => new Date(FIXED_NOW_ISO),
      });

      expect(extractDoctorData(run.data)).toEqual({
        worst: "fail",
        checks: [
          {
            check: "installed",
            status: "fail",
            cause: "atuin-not-found",
            repair: "Install Atuin 18.26.0 or newer and put it on PATH.",
          },
          { check: "pin", status: "skipped", cause: "installed-failed" },
          { check: "version", status: "ok", cause: "up-to-date" },
          { check: "shell-hook", status: "ok", cause: "shell-hook-ok" },
          { check: "filters", status: "skipped", cause: "installed-failed" },
          { check: "database", status: "skipped", cause: "installed-failed" },
          { check: "agent-read", status: "skipped", cause: "installed-failed" },
        ],
      });
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("mixed ok, warn, and fail in-process run reports full checks array", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.27.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-mixed-");
    try {
      const home = join(scratch, "user-home");
      const binDir = join(home, ".atuin", "bin");
      const missingDb = join(home, ".local", "share", "atuin", "history.db");
      mkdirSync(home, { recursive: true });
      writeFakeDoctorAtuin(join(binDir, "atuin"), {
        filters: {
          stdout: '["global", "host", "session", "directory"]\n',
        },
        info: { stdout: `client db path: "${missingDb}"\n` },
        search: { requireSession: true, stdout: "", exitCode: 1 },
      });
      const pinFile = join(home, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: home, PATH: withEnvOnPath(binDir), SHELL: "/bin/zsh" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        now: () => new Date(FIXED_NOW_ISO),
      });

      expect(extractDoctorData(run.data)).toEqual({
        worst: "fail",
        checks: [
          { check: "installed", status: "ok", cause: "installed-ok" },
          {
            check: "pin",
            status: "ok",
            cause: "pin-matched",
            route: "installer",
          },
          {
            check: "version",
            status: "warn",
            cause: "update-available",
            repair: "Raise atuin pin in ~/mise.toml from 18.26.0 to 18.27.0.",
          },
          {
            check: "shell-hook",
            status: "warn",
            cause: "shell-hook-missing",
            repair: 'Add `eval "$(atuin init zsh)"` to ~/.zshrc.',
          },
          {
            check: "filters",
            status: "warn",
            cause: "filter-disabled",
            repair: "Add workspace to search.filters in Atuin config.",
          },
          {
            check: "database",
            status: "fail",
            cause: "database-missing",
            repair:
              "Atuin history database not found at ~/.local/share/atuin/history.db. Run a shell command or atuin import to initialize it.",
          },
          { check: "agent-read", status: "ok", cause: "agent-read-ok" },
        ],
      });
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("handles missing HOME with missing atuin across all seven checks", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-no-home-missing-");
    try {
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { PATH: "", SHELL: "/bin/zsh" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        now: () => new Date(FIXED_NOW_ISO),
      });

      expect(extractDoctorData(run.data)).toEqual({
        worst: "fail",
        checks: [
          {
            check: "installed",
            status: "fail",
            cause: "atuin-not-found",
            repair: "Install Atuin 18.26.0 or newer and put it on PATH.",
          },
          { check: "pin", status: "skipped", cause: "installed-failed" },
          { check: "version", status: "ok", cause: "up-to-date" },
          {
            check: "shell-hook",
            status: "warn",
            cause: "shell-hook-missing",
            repair: 'Add `eval "$(atuin init zsh)"` to ~/.zshrc.',
          },
          { check: "filters", status: "skipped", cause: "installed-failed" },
          { check: "database", status: "skipped", cause: "installed-failed" },
          { check: "agent-read", status: "skipped", cause: "installed-failed" },
        ],
      });
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("handles missing HOME with installed atuin across all seven checks", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-no-home-installed-");
    try {
      const binDir = join(scratch, "bin");
      const dbPath = join(scratch, "atuin", "history.db");
      mkdirSync(dirname(dbPath), { recursive: true });
      writeFileSync(dbPath, "sqlite", "utf8");
      const freshDate = new Date(FIXED_NOW_MS - 60_000);
      utimesSync(dbPath, freshDate, freshDate);
      writeFakeDoctorAtuin(join(binDir, "atuin"), {
        info: { stdout: `client db path: "${dbPath}"\n` },
        search: { requireSession: true, stdout: "", exitCode: 1 },
      });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { PATH: withEnvOnPath(binDir), SHELL: "/bin/zsh" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        now: () => new Date(FIXED_NOW_ISO),
      });

      expect(extractDoctorData(run.data)).toEqual({
        worst: "warn",
        checks: [
          { check: "installed", status: "ok", cause: "installed-ok" },
          { check: "pin", status: "ok", cause: "pin-matched", route: "other" },
          { check: "version", status: "ok", cause: "up-to-date" },
          {
            check: "shell-hook",
            status: "warn",
            cause: "shell-hook-missing",
            repair: 'Add `eval "$(atuin init zsh)"` to ~/.zshrc.',
          },
          { check: "filters", status: "ok", cause: "filters-ok" },
          { check: "database", status: "ok", cause: "database-fresh" },
          { check: "agent-read", status: "ok", cause: "agent-read-ok" },
        ],
      });
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe("A5: doctor privacy across shell-hook, filters, database, and agent-read", () => {
  test("never leaks absolute paths, linked/real home spellings, inherited session, or raw Atuin output", async () => {
    const plantedSecret = "PLANTED_T5_PRIVACY_SECRET_5543";
    const inheritedSession = "INHERITED_SESSION_PRIVACY_7741";
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-privacy-");
    try {
      const realHome = join(scratch, "real-home");
      const linkedHome = join(scratch, "linked-home");
      mkdirSync(realHome, { recursive: true });
      symlinkSync(realHome, linkedHome);

      const binDir = join(realHome, ".atuin", "bin");
      const missingDb = join(
        realHome,
        ".local",
        "share",
        "atuin",
        "history.db",
      );
      writeFakeDoctorAtuin(join(binDir, "atuin"), {
        filters: {
          stdout: `broken ${plantedSecret} ${realHome}\n`,
          stderr: `stderr ${plantedSecret}\n`,
          exitCode: 1,
        },
        info: {
          stdout: `client db path: "${missingDb}"\nextra: ${plantedSecret}\n`,
          stderr: `stderr ${plantedSecret}\n`,
        },
        search: {
          stdout: `bad ${plantedSecret}\n`,
          stderr: `err ${plantedSecret} ${realHome}\n`,
          exitCode: 2,
        },
      });
      const pinFile = join(realHome, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: {
          HOME: linkedHome,
          PATH: withEnvOnPath(binDir),
          SHELL: "/bin/zsh",
          ATUIN_SESSION: inheritedSession,
        },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        now: () => new Date(FIXED_NOW_ISO),
      });

      const realHomeCanonical = realpathSync(realHome);
      const forbidden = [
        plantedSecret,
        inheritedSession,
        realHome,
        linkedHome,
        realHomeCanonical,
        ["", "private", "var", ""].join("/"),
        ["", "var", "folders", ""].join("/"),
      ];
      for (const token of forbidden) {
        expect(run.serialized).not.toContain(token);
      }
      expect(run.serialized).toContain("~/.zshrc");
      expect(run.serialized).toContain("~/.local/share/atuin/history.db");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
