import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runInProcess } from "agent-cli-kernel";
import { createRemctlSetupCli } from "../../src/cli.ts";
import type { DoctorDeadlines } from "../../src/doctor/run.ts";

const fixturesDir = join(import.meta.dir, "..", "fixtures");
export const packageRoot = join(import.meta.dir, "..", "..");
export const bundlePath = join(packageRoot, "dist", "cli.mjs");

const fastDeadlines: DoctorDeadlines = {
  version: 3_000,
  doctor: 2_500,
  lookup: 500,
  shutdown: 500,
};

export function readFixture(name: string): string {
  return readFileSync(join(fixturesDir, name), "utf8");
}

export function writeExecutable(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
  chmodSync(filePath, 0o755);
}

export function writeNonExecutable(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
  chmodSync(filePath, 0o644);
}

function posixSingleQuote(value: string): string {
  return `'${value.replaceAll("'", "'\"'\"'")}'`;
}

function isEnoentError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    Reflect.get(error, "code") === "ENOENT"
  );
}

export function fakeRemctlScript(options: {
  readonly logFile: string;
  readonly versionStdout?: string;
  readonly versionPadBytes?: number;
  readonly versionExitCode?: number;
  readonly doctorStdout?: string;
  readonly doctorStderrBytes?: number;
  readonly doctorExitCode?: number;
  readonly doctorDelayMs?: number;
}): string {
  const versionStdout = options.versionStdout ?? readFixture("version.stdout");
  const versionPadBytes = options.versionPadBytes ?? 0;
  const versionExitCode = options.versionExitCode ?? 0;
  const doctorStdout =
    options.doctorStdout ?? readFixture("agent-report-ok.json");
  const doctorStderrBytes = options.doctorStderrBytes ?? 0;
  const doctorExitCode = options.doctorExitCode ?? 0;
  const doctorDelayMs = options.doctorDelayMs ?? 0;
  const scriptBody = [
    'const { appendFileSync } = require("node:fs");',
    `const logFile = ${JSON.stringify(options.logFile)};`,
    "const argv0 = process.argv[1] ?? '';",
    "const args = process.argv.slice(2);",
    "const allowedEnv = {};",
    "for (const [key, value] of Object.entries(process.env)) {",
    '  if (key.startsWith("REMCTL_") || key.startsWith("PYTHON") || key === "XDG_CONFIG_HOME" || key === "HOME" || key === "PATH" || key === "HTTPS_PROXY") {',
    "    allowedEnv[key] = value;",
    "  }",
    "}",
    "appendFileSync(logFile, JSON.stringify({ argv0, args, env: allowedEnv }) + '\\n');",
    'if (args[0] === "--version") {',
    `  const pad = ${String(versionPadBytes)} > 0 ? " ".repeat(${String(versionPadBytes)}) : "";`,
    `  await Bun.write(Bun.stdout, ${JSON.stringify(versionStdout)} + pad);`,
    `  process.exitCode = ${String(versionExitCode)};`,
    "} else {",
    `  if (${String(doctorDelayMs)} > 0) {`,
    `    await new Promise((resolve) => setTimeout(resolve, ${String(doctorDelayMs)}));`,
    "  }",
    `  if (${String(doctorStderrBytes)} > 0) {`,
    `    await Bun.write(Bun.stderr, "e".repeat(${String(doctorStderrBytes)}));`,
    "  }",
    `  await Bun.write(Bun.stdout, ${JSON.stringify(doctorStdout)});`,
    `  process.exitCode = ${String(doctorExitCode)};`,
    "}",
  ].join("\n");
  return `#!/bin/sh\nexec ${posixSingleQuote(process.execPath)} -e ${posixSingleQuote(scriptBody)} "$0" "$@"\n`;
}

type SpawnLogEntry = {
  readonly argv0: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
};

export function readSpawnLog(logFile: string): readonly SpawnLogEntry[] {
  let raw: string;
  try {
    raw = readFileSync(logFile, "utf8");
  } catch (error: unknown) {
    if (isEnoentError(error)) {
      return [];
    }
    throw error;
  }
  return raw
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== "object" || parsed === null) {
        throw new Error("Invalid spawn log entry.");
      }
      const argv0: unknown = Reflect.get(parsed, "argv0");
      const args: unknown = Reflect.get(parsed, "args");
      const env: unknown = Reflect.get(parsed, "env");
      if (
        typeof argv0 !== "string" ||
        !Array.isArray(args) ||
        typeof env !== "object" ||
        env === null
      ) {
        throw new Error("Malformed spawn log entry.");
      }
      const stringArgs: string[] = [];
      for (const item of args) {
        if (typeof item === "string") stringArgs.push(item);
      }
      const envRecord: Record<string, string | undefined> = {};
      for (const key of Object.keys(env)) {
        const value: unknown = Reflect.get(env, key);
        if (typeof value === "string" || value === undefined) {
          envRecord[key] = value;
        }
      }
      return { argv0, args: stringArgs, env: envRecord };
    });
}

export async function runDoctorInProcess(options: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly execArgv: readonly string[];
  readonly deadlines?: DoctorDeadlines;
  readonly latestReleaseUrl?: string;
}): Promise<{
  readonly causeCode: string;
  readonly exitCode: number;
  readonly outcome: string;
  readonly data: unknown;
  readonly repairAction: string | null;
}> {
  const cli = createRemctlSetupCli({
    env: options.env,
    execArgv: options.execArgv,
    latestReleaseUrl:
      options.latestReleaseUrl ?? "http://127.0.0.1:1/releases/latest",
    deadlines: options.deadlines ?? fastDeadlines,
  });
  const ran = await runInProcess(cli.contract, cli.setup)(["doctor"]);
  if (ran.kind !== "envelope") {
    throw new Error(`Expected envelope, got ${ran.kind}.`);
  }
  return {
    causeCode: ran.envelope.result.causeCode,
    exitCode: ran.envelope.result.exitCode,
    outcome: ran.envelope.result.outcome,
    data: ran.envelope.result.data,
    repairAction: ran.envelope.result.repairAction,
  };
}
