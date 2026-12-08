import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  extractDoctorData,
  readFakeDoctorInvocations,
  runDoctorInProcess,
  startReleaseServer,
  writeFakeDoctorAtuin,
} from "./support/doctor-harness.ts";

const FIXED_NOW_ISO = "2026-12-08T12:00:00.000Z";
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO);
const DAY_MS = 24 * 60 * 60 * 1_000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function snapshotTree(rootDir: string): readonly string[] {
  const entries: string[] = [];
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      const stats = statSync(full);
      const rel = relative(rootDir, full);
      if (stats.isDirectory()) {
        entries.push(`D:${rel}`);
        walk(full);
      } else if (stats.isFile()) {
        entries.push(`F:${rel}:${readFileSync(full, "utf8")}`);
      }
    }
  };
  walk(rootDir);
  return entries;
}

function withEnvOnPath(binDir: string): string {
  const envExe = Bun.which("env");
  const envDir = envExe !== null ? dirname(envExe) : "";
  return envDir !== "" ? `${binDir}:${envDir}` : binDir;
}

function setMtimeMs(filePath: string, mtimeMs: number): void {
  const date = new Date(mtimeMs);
  utimesSync(filePath, date, date);
}

const ALL_SEVEN_CHECKS = [
  "installed",
  "pin",
  "version",
  "shell-hook",
  "filters",
  "database",
  "agent-read",
] as const;

describe("A9: doctor database check", () => {
  test("fails database-missing when db path from atuin info does not exist", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-db-missing-");
    try {
      const home = join(scratch, "user-home");
      const binDir = join(scratch, "bin");
      const dbPath = join(home, ".local", "share", "atuin", "history.db");
      writeFakeDoctorAtuin(join(binDir, "atuin"), {
        info: { stdout: `client db path: "${dbPath}"\n` },
      });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: home, PATH: withEnvOnPath(binDir), SHELL: "/bin/zsh" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        now: () => new Date(FIXED_NOW_ISO),
      });

      const dbCheck = extractDoctorData(run.data).checks.find(
        (c) => c.check === "database",
      );
      expect(dbCheck?.status).toBe("fail");
      expect(dbCheck?.cause).toBe("database-missing");
      expect(dbCheck?.repair).toContain("~/.local/share/atuin/history.db");
      expect(dbCheck?.repair).not.toContain(home);
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test.each([
    {
      label: "bare-path-fresh-boundary-24h-minus-1s",
      quoted: false,
      dbAgeMs: DAY_MS - 1_000,
      walAgeMs: undefined,
      expectedStatus: "ok",
      expectedCause: "database-fresh",
    },
    {
      label: "quoted-path-stale-boundary-24h-plus-1s",
      quoted: true,
      dbAgeMs: DAY_MS + 1_000,
      walAgeMs: undefined,
      expectedStatus: "warn",
      expectedCause: "database-stale",
    },
    {
      label: "stale-db-with-fresh-wal",
      quoted: true,
      dbAgeMs: DAY_MS * 5,
      walAgeMs: 60_000,
      expectedStatus: "ok",
      expectedCause: "database-fresh",
    },
  ] as const)(
    "database freshness handles $label -> $expectedStatus ($expectedCause)",
    async (spec) => {
      const server = startReleaseServer(() =>
        Response.json({ tag_name: "v18.26.0" }),
      );
      const scratch = testFolder(`skills-atuin-t5-db-${spec.label}-`);
      try {
        const home = join(scratch, "user-home");
        const binDir = join(scratch, "bin");
        const dbPath = join(home, ".local", "share", "atuin", "history.db");
        mkdirSync(dirname(dbPath), { recursive: true });
        writeFileSync(dbPath, "sqlite", "utf8");
        setMtimeMs(dbPath, FIXED_NOW_MS - spec.dbAgeMs);
        if (spec.walAgeMs !== undefined) {
          const walPath = `${dbPath}-wal`;
          writeFileSync(walPath, "wal", "utf8");
          setMtimeMs(walPath, FIXED_NOW_MS - spec.walAgeMs);
        }

        const renderedPath = spec.quoted ? `"${dbPath}"` : dbPath;
        writeFakeDoctorAtuin(join(binDir, "atuin"), {
          info: { stdout: `Client:\n  client db path: ${renderedPath}\n` },
        });
        const pinFile = join(scratch, "mise.toml");
        writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

        const run = await runDoctorInProcess({
          env: { HOME: home, PATH: withEnvOnPath(binDir), SHELL: "/bin/zsh" },
          cwd: scratch,
          pinFile,
          latestReleaseUrl: server.url,
          now: () => new Date(FIXED_NOW_ISO),
        });

        const dbCheck = extractDoctorData(run.data).checks.find(
          (c) => c.check === "database",
        );
        expect(dbCheck?.status).toBe(spec.expectedStatus);
        expect(dbCheck?.cause).toBe(spec.expectedCause);
        if (spec.expectedStatus === "warn") {
          expect(dbCheck?.repair).toContain("~/.local/share/atuin/history.db");
          expect(dbCheck?.repair).not.toContain(home);
        }
      } finally {
        await server.stop();
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  );

  test("warns info-unparseable when atuin info omits client db path or exits non-zero", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-db-info-");
    try {
      const home = join(scratch, "user-home");
      const binDir = join(scratch, "bin");
      writeFakeDoctorAtuin(join(binDir, "atuin"), {
        info: { stdout: "RAW_INFO_SECRET_8821\n", exitCode: 0 },
      });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: home, PATH: withEnvOnPath(binDir), SHELL: "/bin/zsh" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        now: () => new Date(FIXED_NOW_ISO),
      });

      const dbCheck = extractDoctorData(run.data).checks.find(
        (c) => c.check === "database",
      );
      expect(dbCheck?.status).toBe("warn");
      expect(dbCheck?.cause).toBe("info-unparseable");
      expect(run.serialized).not.toContain("RAW_INFO_SECRET_8821");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe("A9: doctor agent-read, skipped propagation, and full report", () => {
  test("agent-read generates a fresh throwaway UUID and never inherits caller ATUIN_SESSION", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-agent-read-");
    try {
      const home = join(scratch, "user-home");
      const binDir = join(home, ".atuin", "bin");
      const logFile = join(scratch, "invocations.ndjson");
      const dbPath = join(home, ".local", "share", "atuin", "history.db");
      mkdirSync(dirname(dbPath), { recursive: true });
      writeFileSync(dbPath, "sqlite", "utf8");
      setMtimeMs(dbPath, FIXED_NOW_MS - 60_000);
      writeFileSync(join(home, ".zshrc"), 'eval "$(atuin init zsh)"\n', "utf8");

      writeFakeDoctorAtuin(join(binDir, "atuin"), {
        info: { stdout: `client db path: "${dbPath}"\n` },
        search: { requireSession: true, stdout: "", exitCode: 1 },
        logFile,
      });
      const pinDir = join(scratch, "pin-folder");
      mkdirSync(pinDir, { recursive: true });
      const pinFile = join(pinDir, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const homeBefore = snapshotTree(home);
      const pinBefore = snapshotTree(pinDir);
      const inheritedSentinel = "CALLER_INHERITED_SESSION_SENTINEL_9911";

      const run = await runDoctorInProcess({
        env: {
          HOME: home,
          PATH: withEnvOnPath(binDir),
          SHELL: "/bin/zsh",
          ATUIN_SESSION: inheritedSentinel,
        },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        now: () => new Date(FIXED_NOW_ISO),
      });

      expect(run.exitCode).toBe(0);
      const data = extractDoctorData(run.data);
      expect(data).toEqual({
        worst: "ok",
        checks: [
          { check: "installed", status: "ok", cause: "installed-ok" },
          {
            check: "pin",
            status: "ok",
            cause: "pin-matched",
            route: "installer",
          },
          { check: "version", status: "ok", cause: "up-to-date" },
          { check: "shell-hook", status: "ok", cause: "shell-hook-ok" },
          { check: "filters", status: "ok", cause: "filters-ok" },
          { check: "database", status: "ok", cause: "database-fresh" },
          { check: "agent-read", status: "ok", cause: "agent-read-ok" },
        ],
      });

      const searchCall = readFakeDoctorInvocations(logFile).find(
        (call) => call.argv[0] === "search",
      );
      expect(searchCall).toBeDefined();
      expect(searchCall?.atuinSession).not.toBe(inheritedSentinel);
      expect(searchCall?.atuinSession ?? "").toMatch(UUID_PATTERN);
      expect(run.serialized).not.toContain(inheritedSentinel);
      expect(snapshotTree(home)).toEqual(homeBefore);
      expect(snapshotTree(pinDir)).toEqual(pinBefore);
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("agent-read fails with safe repair when search fails and leaks no stderr", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-agent-fail-");
    try {
      const home = join(scratch, "user-home");
      const binDir = join(scratch, "bin");
      writeFakeDoctorAtuin(join(binDir, "atuin"), {
        search: {
          requireSession: true,
          stderr: "AGENT_READ_SECRET_ERR_4419\n",
          exitCode: 2,
        },
      });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: home, PATH: withEnvOnPath(binDir), SHELL: "/bin/zsh" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
        now: () => new Date(FIXED_NOW_ISO),
      });

      const data = extractDoctorData(run.data);
      expect(data.worst).toBe("fail");
      const agentCheck = data.checks.find((c) => c.check === "agent-read");
      expect(agentCheck?.status).toBe("fail");
      expect(agentCheck?.cause).toBe("agent-read-failed");
      expect(agentCheck?.repair).toBeDefined();
      expect(run.serialized).not.toContain("AGENT_READ_SECRET_ERR_4419");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("missing atuin produces four skipped checks without spawning while version and shell-hook still run", async () => {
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

      const data = extractDoctorData(run.data);
      expect(data.worst).toBe("fail");
      expect(data.checks.map((c) => c.check)).toEqual([...ALL_SEVEN_CHECKS]);
      expect(data.checks[0]?.status).toBe("fail");
      expect(data.checks[0]?.cause).toBe("atuin-not-found");
      expect(data.checks.slice(1)).toEqual([
        { check: "pin", status: "skipped", cause: "installed-failed" },
        { check: "version", status: "ok", cause: "up-to-date" },
        { check: "shell-hook", status: "ok", cause: "shell-hook-ok" },
        { check: "filters", status: "skipped", cause: "installed-failed" },
        { check: "database", status: "skipped", cause: "installed-failed" },
        { check: "agent-read", status: "skipped", cause: "installed-failed" },
      ]);
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("handles missing HOME cleanly across all seven checks without crashing", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-no-home-");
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

      const data = extractDoctorData(run.data);
      expect(data.worst).toBe("fail");
      expect(data.checks.map((c) => c.check)).toEqual([
        "installed",
        "pin",
        "version",
        "shell-hook",
        "filters",
        "database",
        "agent-read",
      ]);
      expect(data.checks[3]?.status).toBe("warn");
      expect(data.checks[3]?.cause).toBe("shell-hook-missing");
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
