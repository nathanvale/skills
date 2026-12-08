import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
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

type FakeDoctorSubcommandResponse = {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number;
  readonly sleepMs?: number;
};

type FakeDoctorAtuinOptions = {
  readonly version?: FakeDoctorSubcommandResponse;
  readonly filters?: FakeDoctorSubcommandResponse;
  readonly info?: FakeDoctorSubcommandResponse;
  readonly search?: FakeDoctorSubcommandResponse & {
    readonly requireSession?: boolean;
  };
  readonly logFile?: string;
};

type FakeDoctorInvocation = {
  readonly argv: readonly string[];
  readonly atuinSession: string | null;
};

function parseDoctorInvocationRow(line: string): FakeDoctorInvocation {
  const parsed: unknown = JSON.parse(line);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Expected JSON object in fake doctor invocation log.");
  }
  const rawArgv: unknown = Reflect.get(parsed, "argv");
  const argv = Array.isArray(rawArgv)
    ? rawArgv.filter((item) => typeof item === "string")
    : [];
  const rawSession: unknown = Reflect.get(parsed, "atuinSession");
  return {
    argv,
    atuinSession: typeof rawSession === "string" ? rawSession : null,
  };
}

export function readFakeDoctorInvocations(
  logFile: string,
): readonly FakeDoctorInvocation[] {
  if (!existsSync(logFile)) {
    return [];
  }
  const text = readFileSync(logFile, "utf8").trim();
  return text.length === 0
    ? []
    : text.split("\n").map(parseDoctorInvocationRow);
}

function normalizeSubcommand(
  response: FakeDoctorSubcommandResponse | undefined,
  defaults: { readonly stdout: string; readonly exitCode: number },
): {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly sleepMs: number;
} {
  return {
    stdout: response?.stdout ?? defaults.stdout,
    stderr: response?.stderr ?? "",
    exitCode: response?.exitCode ?? defaults.exitCode,
    sleepMs: response?.sleepMs ?? 0,
  };
}

export function writeFakeDoctorAtuin(
  targetPath: string,
  options: FakeDoctorAtuinOptions = {},
): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const config = {
    version: normalizeSubcommand(options.version, {
      stdout: "atuin 18.26.0 (NO_GIT)\n",
      exitCode: 0,
    }),
    filters: normalizeSubcommand(options.filters, {
      stdout: '["global", "host", "session", "directory", "workspace"]\n',
      exitCode: 0,
    }),
    info: normalizeSubcommand(options.info, { stdout: "", exitCode: 0 }),
    search: {
      ...normalizeSubcommand(options.search, { stdout: "", exitCode: 1 }),
      requireSession: options.search?.requireSession ?? true,
    },
    logFile: options.logFile ?? null,
  };

  const scriptPath = `${targetPath}.mjs`;
  const script = `
import { appendFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const config = ${JSON.stringify(config)};
const argv = process.argv.slice(2);

if (typeof config.logFile === "string") {
  appendFileSync(
    config.logFile,
    JSON.stringify({
      argv,
      atuinSession: process.env.ATUIN_SESSION ?? null,
      hasAtuinSession: Object.hasOwn(process.env, "ATUIN_SESSION"),
    }) + "\\n",
    "utf8",
  );
}

let mode = config.version;
if (argv[0] === "--version") {
  mode = config.version;
} else if (argv[0] === "config" && argv[1] === "get") {
  mode = config.filters;
} else if (argv[0] === "info") {
  mode = config.info;
} else if (argv[0] === "search") {
  mode = config.search;
  if (mode.requireSession && (!process.env.ATUIN_SESSION || process.env.ATUIN_SESSION === "")) {
    await Bun.write(Bun.stderr, "Error: Failed to find $ATUIN_SESSION\\n");
    process.exitCode = 1;
    mode = null;
  }
}

if (mode !== null) {
  if (mode.sleepMs > 0) {
    await delay(mode.sleepMs);
  }
  if (mode.stdout.length > 0) {
    await Bun.write(Bun.stdout, mode.stdout);
  }
  if (mode.stderr.length > 0) {
    await Bun.write(Bun.stderr, mode.stderr);
  }
  process.exitCode = mode.exitCode;
}
`;
  writeFileSync(scriptPath, script, "utf8");
  const wrapper = [
    "#!/bin/sh",
    `exec "${process.execPath}" --no-env-file "${scriptPath}" "$@"`,
    "",
  ].join("\n");
  writeFileSync(targetPath, wrapper, "utf8");
  chmodSync(targetPath, 0o755);
}

export function writeFakeVersionAtuin(
  targetPath: string,
  options: FakeVersionOptions = {},
): void {
  writeFakeDoctorAtuin(targetPath, {
    version: options,
  });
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
  readonly now?: () => Date;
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
    now: options.now ?? (() => new Date("2026-12-07T00:00:00.000Z")),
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
