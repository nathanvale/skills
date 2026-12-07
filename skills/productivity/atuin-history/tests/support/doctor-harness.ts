import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { runInProcess } from "agent-cli-kernel";
import { createAtuinHistoryCli } from "../../src/cli.ts";

export const DOCTOR_DEADLINES = {
  atuin: 1_000,
  lookup: 1_000,
} as const;

type FakeVersionOptions = {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number;
};

export function writeFakeVersionAtuin(
  targetPath: string,
  options: FakeVersionOptions = {},
): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const stdout = options.stdout ?? "atuin 18.26.0 (NO_GIT)\n";
  const stderr = options.stderr ?? "";
  const exitCode = options.exitCode ?? 0;
  const scriptPath = `${targetPath}.mjs`;
  const script = [
    `const out = ${JSON.stringify(stdout)};`,
    `const err = ${JSON.stringify(stderr)};`,
    "if (out.length > 0) { await Bun.write(Bun.stdout, out); }",
    "if (err.length > 0) { await Bun.write(Bun.stderr, err); }",
    `process.exitCode = ${String(exitCode)};`,
    "",
  ].join("\n");
  writeFileSync(scriptPath, script, "utf8");
  const wrapper = [
    "#!/bin/sh",
    `exec "${process.execPath}" --no-env-file "${scriptPath}" "$@"`,
    "",
  ].join("\n");
  writeFileSync(targetPath, wrapper, "utf8");
  chmodSync(targetPath, 0o755);
}

type DoctorCheckRow = {
  readonly check: string;
  readonly status: string;
  readonly cause: string;
  readonly repair?: string;
  readonly route?: string;
};

type DoctorData = {
  readonly worst: string;
  readonly checks: readonly DoctorCheckRow[];
};

export function extractDoctorData(data: unknown): DoctorData {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error("Expected doctor data object.");
  }
  const worst: unknown = Reflect.get(data, "worst");
  const checks: unknown = Reflect.get(data, "checks");
  if (typeof worst !== "string" || !Array.isArray(checks)) {
    throw new Error("Malformed doctor data.");
  }
  const rows: DoctorCheckRow[] = [];
  for (const item of checks) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error("Malformed doctor check row.");
    }
    const check: unknown = Reflect.get(item, "check");
    const status: unknown = Reflect.get(item, "status");
    const cause: unknown = Reflect.get(item, "cause");
    const repair: unknown = Reflect.get(item, "repair");
    const route: unknown = Reflect.get(item, "route");
    if (
      typeof check !== "string" ||
      typeof status !== "string" ||
      typeof cause !== "string"
    ) {
      throw new Error("Malformed doctor check fields.");
    }
    const row: {
      check: string;
      status: string;
      cause: string;
      repair?: string;
      route?: string;
    } = { check, status, cause };
    if (typeof repair === "string") {
      row.repair = repair;
    }
    if (typeof route === "string") {
      row.route = route;
    }
    rows.push(row);
  }
  return { worst, checks: rows };
}

export function startReleaseServer(
  handler: (request: Request) => Response | Promise<Response>,
): {
  readonly url: string;
  readonly stop: () => Promise<void>;
} {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: handler,
  });
  return {
    url: `http://127.0.0.1:${String(server.port)}/latest`,
    stop: async () => {
      await server.stop(true);
    },
  };
}

export async function runDoctorInProcess(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly pinFile: string;
  readonly latestReleaseUrl: string;
  readonly execArgv?: readonly string[];
  readonly deadlines?: { readonly atuin: number; readonly lookup: number };
}): Promise<{
  readonly causeCode: string;
  readonly exitCode: number;
  readonly data: unknown;
  readonly serialized: string;
}> {
  const runtime = createAtuinHistoryCli({
    env: options.env,
    cwd: options.cwd,
    execArgv: options.execArgv ?? ["--no-env-file"],
    now: () => new Date("2026-12-07T00:00:00.000Z"),
    pinFile: options.pinFile,
    latestReleaseUrl: options.latestReleaseUrl,
    deadlines: options.deadlines ?? DOCTOR_DEADLINES,
  });
  const ran = await runInProcess(
    runtime.contract,
    runtime.setup,
  )(["doctor", "--json"]);
  if (ran.kind !== "envelope") {
    throw new Error(`Expected envelope, got ${ran.kind}.`);
  }
  return {
    causeCode: ran.envelope.result.causeCode,
    exitCode: ran.envelope.result.exitCode,
    data: ran.envelope.result.data,
    serialized: JSON.stringify(ran.envelope),
  };
}
