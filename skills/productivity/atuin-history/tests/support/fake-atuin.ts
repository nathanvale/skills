import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { testFolder } from "@repo/test-support";

const bundlePath = resolve(import.meta.dir, "..", "..", "dist", "cli.mjs");

type FakeAtuinEntry = {
  readonly id: string;
  readonly timestamp: string;
  readonly duration_ns: number;
  readonly exit: number;
  readonly command: string;
  readonly cwd: string;
  readonly session: string;
  readonly hostname: string;
  readonly author: string;
  readonly intent: string | null;
  readonly deleted_at: string | null;
  readonly shell: string;
  readonly author_kind: string | null;
};

type FakeAtuinScenario = {
  readonly requireSession?: boolean;
  readonly entries?: readonly FakeAtuinEntry[];
  readonly exitCode?: number;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly sleepMs?: number;
  readonly killSignal?: "SIGTERM" | "SIGKILL";
  readonly stdoutRepeatBytes?: number;
};

type ParsedEnvelope = {
  readonly commandIdentity: string;
  readonly causeCode: string;
  readonly exitCode: number;
  readonly message: string;
  readonly data: unknown;
};

export function parseEnvelope(stdout: string): ParsedEnvelope {
  const parsed: unknown = JSON.parse(stdout);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Expected JSON envelope object, got: ${stdout}`);
  }
  const result: unknown = Reflect.get(parsed, "result");
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    throw new Error(`Expected result object in envelope, got: ${stdout}`);
  }
  const message: unknown = Reflect.get(parsed, "message");
  const commandIdentity: unknown = Reflect.get(result, "commandIdentity");
  const causeCode: unknown = Reflect.get(result, "causeCode");
  const exitCode: unknown = Reflect.get(result, "exitCode");
  const data: unknown = Reflect.get(result, "data");
  if (
    typeof commandIdentity !== "string" ||
    typeof causeCode !== "string" ||
    typeof exitCode !== "number" ||
    typeof message !== "string"
  ) {
    throw new Error(`Malformed envelope result: ${stdout}`);
  }
  return { commandIdentity, causeCode, exitCode, message, data };
}

type FakeAtuinLog = {
  readonly argv: readonly string[];
  readonly atuinSession: string | null;
  readonly hasAtuinSession: boolean;
  readonly atuinQuery: string | null;
  readonly hasAtuinQuery: boolean;
  readonly path: string | null;
};

type FakeAtuinHarness = {
  readonly root: string;
  readonly binDir: string;
  readonly cwdDir: string;
  readonly homeDir: string;
  readonly logFile: string;
  readonly spawnMarkerFile: string;
  readonly setScenario: (scenario: FakeAtuinScenario) => void;
  readonly writeDotEnv: (content: string) => void;
  readonly readLogs: () => readonly FakeAtuinLog[];
  readonly hasSpawned: () => boolean;
  readonly closedEnv: (
    overrides?: Readonly<Record<string, string | undefined>>,
  ) => Record<string, string>;
  readonly runBundle: (
    args: readonly string[],
    options?: {
      readonly envOverrides?: Readonly<Record<string, string | undefined>>;
      readonly includeNoEnvFile?: boolean;
      readonly cwd?: string;
    },
  ) => {
    readonly exitCode: number;
    readonly stdout: string;
    readonly stderr: string;
  };
  readonly cleanup: () => void;
};

const fakeAtuinScript = `
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const scenarioPath = process.argv[2];
const logPath = process.argv[3];
const markerPath = process.argv[4];
const forwardedArgv = process.argv.slice(5);

writeFileSync(markerPath, "spawned\\n", "utf8");

const record = {
  argv: forwardedArgv,
  atuinSession: process.env.ATUIN_SESSION ?? null,
  hasAtuinSession: Object.hasOwn(process.env, "ATUIN_SESSION"),
  atuinQuery: process.env.ATUIN_QUERY ?? null,
  hasAtuinQuery: Object.hasOwn(process.env, "ATUIN_QUERY"),
  path: process.env.PATH ?? null,
};
appendFileSync(logPath, JSON.stringify(record) + "\\n", "utf8");

const scenario = JSON.parse(readFileSync(scenarioPath, "utf8"));

if (typeof scenario.sleepMs === "number" && scenario.sleepMs > 0) {
  await delay(scenario.sleepMs);
}

if (typeof scenario.killSignal === "string") {
  if (typeof scenario.stdout === "string" && scenario.stdout.length > 0) {
    await Bun.write(Bun.stdout, scenario.stdout);
  }
  if (typeof scenario.stderr === "string" && scenario.stderr.length > 0) {
    await Bun.write(Bun.stderr, scenario.stderr);
  }
  process.kill(process.pid, scenario.killSignal);
  await delay(5_000);
}

if (scenario.requireSession !== false && (!process.env.ATUIN_SESSION || process.env.ATUIN_SESSION === "")) {
  await Bun.write(
    Bun.stderr,
    " ERROR error=Failed to find $ATUIN_SESSION in the environment. Check that you have correctly set up your shell.\\n" +
    "Error: Failed to find $ATUIN_SESSION in the environment. Check that you have correctly set up your shell.\\n",
  );
  process.exitCode = 1;
} else if (typeof scenario.stdoutRepeatBytes === "number" && scenario.stdoutRepeatBytes > 0) {
  await Bun.write(Bun.stdout, "x".repeat(scenario.stdoutRepeatBytes));
  process.exitCode = typeof scenario.exitCode === "number" ? scenario.exitCode : 0;
} else {
  if (typeof scenario.stderr === "string" && scenario.stderr.length > 0) {
    await Bun.write(Bun.stderr, scenario.stderr);
  }

  if (typeof scenario.stdout === "string") {
    if (scenario.stdout.length > 0) {
      await Bun.write(Bun.stdout, scenario.stdout);
    }
    process.exitCode = typeof scenario.exitCode === "number" ? scenario.exitCode : 0;
  } else {
    const entries = Array.isArray(scenario.entries) ? scenario.entries : [];
    let limit = entries.length;
    const limitIndex = forwardedArgv.indexOf("--limit");
    if (limitIndex >= 0 && typeof forwardedArgv[limitIndex + 1] === "string") {
      const parsed = Number.parseInt(forwardedArgv[limitIndex + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 0) {
        limit = parsed;
      }
    }

    const sliced = entries.slice(0, limit);
    if (sliced.length === 0) {
      process.exitCode = typeof scenario.exitCode === "number" ? scenario.exitCode : 1;
    } else {
      const payload = sliced.map((entry) => JSON.stringify(entry) + "\\n").join("");
      await Bun.write(Bun.stdout, payload);
      process.exitCode = typeof scenario.exitCode === "number" ? scenario.exitCode : 0;
    }
  }
}
`;

function parseFakeAtuinLog(line: string): FakeAtuinLog {
  const parsed: unknown = JSON.parse(line);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Fake Atuin log line was not a JSON object.");
  }
  const rawArgv: unknown = Reflect.get(parsed, "argv");
  const argv: string[] = [];
  if (Array.isArray(rawArgv)) {
    for (const item of rawArgv) {
      if (typeof item === "string") {
        argv.push(item);
      }
    }
  }
  const atuinSession: unknown = Reflect.get(parsed, "atuinSession");
  const hasAtuinSession: unknown = Reflect.get(parsed, "hasAtuinSession");
  const atuinQuery: unknown = Reflect.get(parsed, "atuinQuery");
  const hasAtuinQuery: unknown = Reflect.get(parsed, "hasAtuinQuery");
  const pathValue: unknown = Reflect.get(parsed, "path");
  return {
    argv,
    atuinSession: typeof atuinSession === "string" ? atuinSession : null,
    hasAtuinSession: hasAtuinSession === true,
    atuinQuery: typeof atuinQuery === "string" ? atuinQuery : null,
    hasAtuinQuery: hasAtuinQuery === true,
    path: typeof pathValue === "string" ? pathValue : null,
  };
}

export function createFakeAtuinHarness(
  initialScenario: FakeAtuinScenario = { requireSession: true, entries: [] },
): FakeAtuinHarness {
  const root = testFolder("skills-atuin-t1-");
  const binDir = join(root, "bin");
  const cwdDir = join(root, "work");
  const homeDir = join(root, "home");
  const tmpDir = join(root, "tmp");
  const scenarioFile = join(root, "scenario.json");
  const logFile = join(root, "invocations.ndjson");
  const spawnMarkerFile = join(root, "spawned.marker");
  const scriptFile = join(root, "fake-atuin.mjs");
  const wrapperFile = join(binDir, "atuin");

  mkdirSync(binDir, { recursive: true });
  mkdirSync(cwdDir, { recursive: true });
  mkdirSync(homeDir, { recursive: true });
  mkdirSync(tmpDir, { recursive: true });
  writeFileSync(scriptFile, fakeAtuinScript, "utf8");
  writeFileSync(scenarioFile, JSON.stringify(initialScenario), "utf8");

  const wrapper = [
    "#!/bin/sh",
    `exec "${process.execPath}" --no-env-file "${scriptFile}" "${scenarioFile}" "${logFile}" "${spawnMarkerFile}" "$@"`,
    "",
  ].join("\n");
  writeFileSync(wrapperFile, wrapper, "utf8");
  chmodSync(wrapperFile, 0o755);

  const envExecutable = Bun.which("env");
  const envDir = envExecutable !== null ? dirname(envExecutable) : "";
  const closedPath = envDir !== "" ? `${binDir}:${envDir}` : binDir;

  const closedEnv = (
    overrides?: Readonly<Record<string, string | undefined>>,
  ): Record<string, string> => {
    const base: Record<string, string> = {
      PATH: closedPath,
      HOME: homeDir,
      TMPDIR: tmpDir,
    };
    if (overrides !== undefined) {
      for (const [key, value] of Object.entries(overrides)) {
        if (value === undefined) {
          delete base[key];
        } else {
          base[key] = value;
        }
      }
    }
    return base;
  };

  return {
    root,
    binDir,
    cwdDir,
    homeDir,
    logFile,
    spawnMarkerFile,
    setScenario: (scenario: FakeAtuinScenario): void => {
      writeFileSync(scenarioFile, JSON.stringify(scenario), "utf8");
    },
    writeDotEnv: (content: string): void => {
      writeFileSync(join(cwdDir, ".env"), content, "utf8");
    },
    readLogs: (): readonly FakeAtuinLog[] => {
      if (!existsSync(logFile)) return [];
      const text = readFileSync(logFile, "utf8").trim();
      if (text === "") return [];
      return text.split("\n").map((line) => parseFakeAtuinLog(line));
    },
    hasSpawned: (): boolean => existsSync(spawnMarkerFile),
    closedEnv,
    runBundle: (args, options) => {
      const includeNoEnvFile = options?.includeNoEnvFile ?? true;
      const command = includeNoEnvFile
        ? [process.execPath, "--no-env-file", bundlePath, ...args]
        : [process.execPath, bundlePath, ...args];
      const proc = Bun.spawnSync(command, {
        cwd: options?.cwd ?? cwdDir,
        env: closedEnv(options?.envOverrides),
        stdout: "pipe",
        stderr: "pipe",
      });
      return {
        exitCode: proc.exitCode,
        stdout: proc.stdout.toString(),
        stderr: proc.stderr.toString(),
      };
    },
    cleanup: (): void => {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export function writeMarkerAtuinStub(
  binDir: string,
  markerFile: string,
  label: string,
): string {
  const executable = join(binDir, "atuin");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(
    executable,
    `#!/bin/sh\nprintf '${label}\\n' > "${markerFile}"\nexit 0\n`,
    "utf8",
  );
  chmodSync(executable, 0o755);
  const envExecutable = Bun.which("env");
  const envDir = envExecutable !== null ? dirname(envExecutable) : "";
  return envDir !== "" ? `${binDir}:${envDir}` : binDir;
}

export function makeFixtureEntry(
  overrides: Partial<FakeAtuinEntry> = {},
): FakeAtuinEntry {
  return {
    id: "01900000000070008000000000000001",
    timestamp: "2026-12-07T01:02:03.000000000Z",
    duration_ns: 42_400_000,
    exit: 0,
    command: "git status --short -b",
    cwd: "/workspace/sample-project",
    session: "01900000000070008000000000000099",
    hostname: "example-host:HOSTID",
    author: "example-person",
    intent: null,
    deleted_at: null,
    shell: "zsh",
    author_kind: null,
    ...overrides,
  };
}
