import { expect } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type Ran = {
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
};

export type RunOptions = {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly timeout?: number;
};

export function switchEnv(stateHome: string): Record<string, string> {
  return {
    PATH: process.env.PATH ?? "",
    HOME: stateHome,
    NATHANVALE_SKILLS_STATE_HOME: stateHome,
  };
}

export function baseEnv(stateHome: string): Record<string, string> {
  return {
    ...switchEnv(stateHome),
    NATHANVALE_SKILLS_RECORDING: "on",
  };
}

export function runCli(
  cli: string,
  args: readonly string[],
  options: RunOptions,
): Ran {
  const ran = Bun.spawnSync([process.execPath, cli, ...args], {
    cwd: options.cwd,
    env: options.env,
    stdout: "pipe",
    stderr: "pipe",
    timeout: options.timeout ?? 20_000,
    killSignal: "SIGKILL",
  });
  return {
    exitCode: ran.exitCode,
    signal: ran.signalCode === undefined ? null : String(ran.signalCode),
    stdout: ran.stdout.toString(),
    stderr: ran.stderr.toString(),
  };
}

export function envelopeOf(ran: Ran): unknown {
  if (ran.stderr !== "" || ran.stdout === "")
    throw new Error(
      `Expected one JSON envelope on stdout and empty stderr; got exit ${String(ran.exitCode)}, stdout ${JSON.stringify(ran.stdout)} and stderr ${JSON.stringify(ran.stderr)}.`,
    );
  return JSON.parse(ran.stdout);
}

type StoredFile = {
  readonly name: string;
  readonly mode: number;
  readonly body: unknown;
};

export function recordsIn(folder: string): readonly StoredFile[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => name.endsWith(".json") && !name.startsWith("."))
    .toSorted()
    .map((name) => {
      const body: unknown = JSON.parse(
        readFileSync(join(folder, name), "utf8"),
      );
      return { name, mode: statSync(join(folder, name)).mode & 0o777, body };
    });
}

export function folderMode(folder: string): number {
  return statSync(folder).mode & 0o777;
}

export function entriesIn(folder: string): readonly string[] {
  return existsSync(folder) ? readdirSync(folder).toSorted() : [];
}

export function matching(pattern: RegExp): unknown {
  return expect.stringMatching(pattern);
}

export function anyText(): unknown {
  return expect.any(String);
}

export function anyNumber(): unknown {
  return expect.any(Number);
}

export function containing(value: object): unknown {
  return expect.objectContaining(value);
}

type OperationRecord = {
  readonly intent: unknown;
  readonly events: readonly unknown[];
};

function framedBodies(text: string): readonly unknown[] {
  const lines = text.split("\n");
  return lines.flatMap((line, index): readonly unknown[] => {
    const body = lines[index + 1];
    if (!line.startsWith("C3S1 ") || body === undefined) return [];
    const parsed: unknown = JSON.parse(body);
    return [parsed];
  });
}

export function operationsIn(stateRoot: string): readonly OperationRecord[] {
  return casesIn(join(stateRoot, "switch-state", "operations"));
}

export function settledIn(stateRoot: string): readonly OperationRecord[] {
  return casesIn(join(stateRoot, "switch-state", "settled"));
}

function casesIn(folder: string): readonly OperationRecord[] {
  return entriesIn(folder).map((name) => {
    const [intent] = framedBodies(
      readFileSync(join(folder, name, "intent"), "utf8"),
    );
    const eventsFile = join(folder, name, "events");
    return {
      intent,
      events: existsSync(eventsFile)
        ? framedBodies(readFileSync(eventsFile, "utf8"))
        : [],
    };
  });
}
