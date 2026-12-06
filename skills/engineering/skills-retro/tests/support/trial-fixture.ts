import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { envelopeOf } from "@repo/use-records/testing";

export function envelopeResult(ran: Parameters<typeof envelopeOf>[0]): {
  readonly causeCode: unknown;
  readonly message: unknown;
  readonly data: unknown;
} {
  const raw = envelopeOf(ran);
  if (typeof raw !== "object" || raw === null) {
    throw new Error("Missing object in CLI JSON envelope.");
  }
  const result: unknown = Reflect.get(raw, "result");
  if (typeof result !== "object" || result === null) {
    throw new Error("Missing result object in CLI JSON envelope.");
  }
  return {
    causeCode: Reflect.get(result, "causeCode"),
    message: Reflect.get(raw, "message"),
    data: Reflect.get(result, "data"),
  };
}

function scrubbedGitEnv(): Record<string, string> {
  const env: Record<string, string> = {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("GIT_")) env[key] = value;
  }
  return env;
}

export function runFixtureGit(
  repo: string,
  ...args: readonly string[]
): string {
  const ran = Bun.spawnSync(["git", "-C", repo, ...args], {
    env: scrubbedGitEnv(),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (ran.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${ran.stderr.toString()}`);
  }
  return ran.stdout.toString().trim();
}

export function initFixtureRepo(repo: string): void {
  mkdirSync(repo, { recursive: true });
  runFixtureGit(repo, "init", "-q");
  runFixtureGit(repo, "config", "user.email", "test@example.com");
  runFixtureGit(repo, "config", "user.name", "Test");
  runFixtureGit(repo, "config", "maintenance.auto", "false");
  runFixtureGit(repo, "config", "gc.auto", "0");
}

export function writeTrialFile(
  dir: string,
  name: string,
  payload: {
    readonly arm:
      | { readonly kind: "old" | "new"; readonly commit: string }
      | { readonly kind: "no-skill" };
    readonly passed: boolean;
    readonly time?: string;
    readonly model?: string;
    readonly costUsd?: number;
  },
): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, name),
    `${JSON.stringify({
      format: 1,
      time: payload.time ?? "2026-12-20T03:00:00.000Z",
      arm: payload.arm,
      pins: {
        model: payload.model ?? "neon-medium",
        harness: "neon-run",
        turnLimit: 12,
      },
      passed: payload.passed,
      checks: [{ name: "behaviour", exitCode: payload.passed ? 0 : 1 }],
      ...(payload.costUsd === undefined ? {} : { costUsd: payload.costUsd }),
    })}\n`,
  );
}

export function writeTrialBatch(
  dir: string,
  prefix: string,
  arm:
    | { readonly kind: "old" | "new"; readonly commit: string }
    | { readonly kind: "no-skill" },
  passed: number,
  total: number,
  options: {
    readonly time?: string;
    readonly model?: string;
    readonly costUsd?: number;
  } = {},
): void {
  for (let index = 0; index < total; index += 1) {
    writeTrialFile(dir, `${prefix}-${String(index)}.json`, {
      arm,
      passed: index < passed,
      ...(options.time === undefined ? {} : { time: options.time }),
      ...(options.model === undefined ? {} : { model: options.model }),
      ...(options.costUsd === undefined ? {} : { costUsd: options.costUsd }),
    });
  }
}
