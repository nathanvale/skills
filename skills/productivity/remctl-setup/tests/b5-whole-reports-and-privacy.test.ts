import { describe, expect, test } from "bun:test";
import {
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  bundlePath,
  fakeRemctlScript,
  readFixture,
  runDoctorInProcess,
  writeExecutable,
} from "./support/fake-remctl.ts";

function snapshotTree(
  root: string,
  ignoreRelative: ReadonlySet<string>,
): readonly {
  readonly path: string;
  readonly kind: "dir" | "file";
  readonly size: number;
  readonly content: string | null;
}[] {
  const entries: {
    readonly path: string;
    readonly kind: "dir" | "file";
    readonly size: number;
    readonly content: string | null;
  }[] = [];
  const visit = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      const rel = relative(root, full);
      if (ignoreRelative.has(rel)) continue;
      const info = statSync(full);
      if (info.isDirectory()) {
        entries.push({ path: rel, kind: "dir", size: 0, content: null });
        visit(full);
      } else if (info.isFile()) {
        entries.push({
          path: rel,
          kind: "file",
          size: info.size,
          content: readFileSync(full, "utf8"),
        });
      }
    }
  };
  visit(root);
  return entries;
}

function homeSpellings(homePath: string): readonly string[] {
  const realHome = realpathSync(homePath);
  const spellings = new Set<string>([homePath, realHome]);
  const privatePrefix = ["", "private"].join("/");
  const varPrefix = ["", "var", ""].join("/");
  for (const candidate of [...spellings]) {
    if (candidate.startsWith(`${privatePrefix}/`)) {
      spellings.add(candidate.slice(privatePrefix.length));
    } else if (candidate.startsWith(varPrefix)) {
      spellings.add(`${privatePrefix}${candidate}`);
    }
  }
  return [...spellings];
}

describe("B5: whole reports, read-only home, privacy, and offline bundle", () => {
  test("all-ok home with real recorded agent-report-ok.json emits exact checks array and leaves home unchanged", async () => {
    const server = Bun.serve({
      port: 0,
      fetch() {
        return new Response('{"tag_name":"v2.8.0"}', { status: 200 });
      },
    });
    const home = testFolder("skills-remctl-b5-ok-");
    const logDir = testFolder("skills-remctl-b5-ok-log-");
    try {
      const logFile = join(logDir, "spawn.log");
      writeExecutable(
        join(home, "bin", "remctl"),
        fakeRemctlScript({
          logFile,
          doctorStdout: readFixture("agent-report-ok.json"),
        }),
      );
      writeFileSync(join(home, "sentinel.txt"), "untouched-home\n", "utf8");
      const before = snapshotTree(home, new Set());

      const res = await runDoctorInProcess({
        env: { HOME: home, PATH: "" },
        execArgv: ["--no-env-file"],
        latestReleaseUrl: `http://127.0.0.1:${String(server.port)}/releases/latest`,
      });

      expect(res.exitCode).toBe(0);
      expect(res.causeCode).toBe("SUCCESS_UNCHANGED");
      expect(res.data).toEqual({
        worst: "ok",
        checks: [
          { check: "installed", status: "ok", cause: null, repair: null },
          { check: "identity", status: "ok", cause: null, repair: null },
          { check: "version", status: "ok", cause: null, repair: null },
          { check: "ready", status: "ok", cause: null, repair: null },
        ],
      });
      expect(snapshotTree(home, new Set())).toEqual(before);
    } finally {
      await server.stop(true);
      rmSync(home, { recursive: true, force: true });
      rmSync(logDir, { recursive: true, force: true });
    }
  });

  test("mixed ok/warn/fail home emits exact checks array, leaves home unchanged, and leaks no secrets or home path in any spelling", async () => {
    const server = Bun.serve({
      port: 0,
      fetch() {
        return new Response('{"tag_name":"v2.10.0"}', { status: 200 });
      },
    });
    const home = testFolder("skills-remctl-b5-mixed-");
    const logDir = testFolder("skills-remctl-b5-mixed-log-");
    try {
      const logFile = join(logDir, "spawn.log");
      const plantedSecret = "planted-secret-token-b5-7741";
      const duplicatePhrase = readFixture("duplicate-phrase.txt").trim();
      const mixedReport = JSON.stringify({
        ok: false,
        warnings: 2,
        failures: 1,
        access: { direct: { ready: false }, effective: { ready: false } },
        capabilityHost: {
          fullReady: true,
          app: { signature: { teamID: "4W35M4UN6R" } },
        },
        checks: [
          {
            name: "automation",
            status: "warn",
            detail: `Capability Host Automation access: targetNotRunning (${plantedSecret})`,
            fix: `Open Reminders from ${home}/${plantedSecret}/Reminders.app`,
          },
          {
            name: "mcp_clients",
            status: "warn",
            detail: `Claude Code MCP entry ${duplicatePhrase} (${plantedSecret})`,
            fix: `Edit ~/${plantedSecret}/.mcp.json`,
          },
          {
            name: "permissions_helper",
            status: "fail",
            detail: `Missing helper at ${home}/${plantedSecret}`,
            fix: `Reinstall helper at ${home}/${plantedSecret}/remctl-permissions`,
          },
          {
            name: "effective_access",
            status: "fail",
            detail: plantedSecret,
            fix: "Should be skipped while ready fails",
          },
        ],
      });

      writeExecutable(
        join(home, "bin", "remctl"),
        fakeRemctlScript({ logFile, doctorStdout: mixedReport }),
      );
      const before = snapshotTree(home, new Set());

      const res = await runDoctorInProcess({
        env: { HOME: home, PATH: "" },
        execArgv: ["--no-env-file"],
        latestReleaseUrl: `http://127.0.0.1:${String(server.port)}/releases/latest`,
      });

      expect(res.exitCode).toBe(0);
      expect(res.data).toEqual({
        worst: "fail",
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
          {
            check: "ready",
            status: "fail",
            cause: "not-ready",
            repair:
              "Run `remctl onboard --json --no-mcp`, then complete the attended steps it reports.",
          },
          {
            check: "remctl:automation",
            status: "warn",
            cause: "automation",
            repair: "open -g -a Reminders",
          },
          {
            check: "remctl:mcp_clients",
            status: "warn",
            cause: "mcp-duplicate",
            repair: "remctl mcp remove --client claude-code",
          },
          {
            check: "remctl:permissions_helper",
            status: "fail",
            cause: "permissions_helper",
            repair: "Reinstall helper at remctl-permissions",
          },
        ],
      });

      const serialized = JSON.stringify(res.data);
      expect(serialized).not.toContain(plantedSecret);
      expect(serialized).not.toContain(duplicatePhrase);
      for (const spelling of homeSpellings(home)) {
        expect(serialized).not.toContain(spelling);
      }
      expect(snapshotTree(home, new Set())).toEqual(before);
    } finally {
      await server.stop(true);
      rmSync(home, { recursive: true, force: true });
      rmSync(logDir, { recursive: true, force: true });
    }
  });

  test("not-installed home emits exact skipped cascade and leaves home unchanged", async () => {
    const home = testFolder("skills-remctl-b5-missing-");
    try {
      writeFileSync(join(home, "sentinel.txt"), "empty-home\n", "utf8");
      const before = snapshotTree(home, new Set());

      const res = await runDoctorInProcess({
        env: { HOME: home, PATH: join(home, "no-such-bin") },
        execArgv: ["--no-env-file"],
      });

      expect(res.exitCode).toBe(0);
      expect(res.data).toEqual({
        worst: "fail",
        checks: [
          {
            check: "installed",
            status: "fail",
            cause: "not-installed",
            repair:
              "Download RemCTL-arm64.dmg from the latest release and open 'Install RemCTL' (Intel: clone viticci/remctl, run `xcode-select --install`, then `./install.sh --from-source --bootstrap`).",
          },
          { check: "identity", status: "skipped", cause: null, repair: null },
          { check: "version", status: "skipped", cause: null, repair: null },
          { check: "ready", status: "skipped", cause: null, repair: null },
        ],
      });
      expect(snapshotTree(home, new Set())).toEqual(before);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("unmodified bundle offline with HTTPS_PROXY=http://127.0.0.1:1 exits 0, warns latest-unknown, and leaks no secrets or home path", () => {
    const home = testFolder("skills-remctl-b5-bundle-");
    const logDir = testFolder("skills-remctl-b5-bundle-log-");
    try {
      const plantedSecret = "bundle-planted-secret-9921";
      const logFile = join(logDir, "spawn.log");
      writeExecutable(
        join(home, "bin", "remctl"),
        fakeRemctlScript({
          logFile,
          doctorStdout: readFixture("agent-report-ok.json"),
        }),
      );
      const before = snapshotTree(home, new Set());

      const ran = Bun.spawnSync(
        [process.execPath, "--no-env-file", bundlePath, "doctor", "--json"],
        {
          cwd: home,
          env: {
            HOME: home,
            PATH: process.env.PATH ?? "",
            HTTPS_PROXY: "http://127.0.0.1:1",
            BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
            REMCTL_SECRET_PROBE: plantedSecret,
          },
          stdout: "pipe",
          stderr: "pipe",
          timeout: 15_000,
        },
      );

      expect(ran.exitedDueToTimeout).toBe(false);
      expect(ran.exitCode).toBe(0);
      const stdout = ran.stdout.toString();
      const stderr = ran.stderr.toString();
      expect(stderr).toBe("");

      const envelope: unknown = JSON.parse(stdout);
      expect(envelope).toMatchObject({
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          exitCode: 0,
          data: {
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
          },
        },
      });

      const allOutput = `${stdout}\n${stderr}`;
      expect(allOutput).not.toContain(plantedSecret);
      for (const spelling of homeSpellings(home)) {
        expect(allOutput).not.toContain(spelling);
      }
      expect(snapshotTree(home, new Set())).toEqual(before);
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(logDir, { recursive: true, force: true });
    }
  });
});
