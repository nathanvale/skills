import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { delimiter } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type {
  ParsedPath,
  ProgramsCapability,
  contractFor,
} from "agent-cli-kernel";
import { makeEpochMilliseconds } from "./brands.ts";
import type {
  CandidateName,
  EpochMilliseconds,
  Milliseconds,
} from "./brands.ts";

export type PathBoundary = ReturnType<typeof contractFor>["boundary"];

export type ProgramsInspector = Pick<ProgramsCapability, "inspect">;

export type HttpResponseLike = {
  readonly status: number;
  readonly ok: boolean;
  readonly json: () => Promise<unknown>;
  readonly getHeader?: (name: string) => string | null;
  readonly cancel?: () => Promise<void>;
};

export type GitHubTokenResolution =
  | {
      readonly status: "authenticated";
      readonly token: string;
      readonly source: "env" | "gh";
    }
  | { readonly status: "unauthenticated" };

export type FetchLike = (
  url: string,
  init: {
    readonly method: "GET" | "HEAD";
    readonly headers?: Readonly<Record<string, string>>;
    readonly redirect?: "manual" | "follow";
    readonly signal?: AbortSignal;
  },
) => Promise<HttpResponseLike>;

export type ScreenPorts = {
  readonly fetch: FetchLike;
  readonly readTextFile: (
    path: string,
  ) => { readonly ok: true; readonly text: string } | { readonly ok: false };
  readonly readStdin: () =>
    | { readonly ok: true; readonly text: string }
    | { readonly ok: false };
  readonly listPathBinaries: (
    env: Readonly<Record<string, string | undefined>>,
  ) => ReadonlySet<string>;
  readonly hasExecutable: (options: {
    readonly name: string;
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly boundary: PathBoundary;
  }) => boolean;
  readonly hasManpage: (options: {
    readonly name: CandidateName;
    readonly programs: ProgramsInspector;
    readonly boundary: PathBoundary;
    readonly env: Readonly<Record<string, string | undefined>>;
  }) => Promise<boolean>;
  readonly resolveGitHubToken: (options: {
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly programs: ProgramsInspector;
    readonly boundary: PathBoundary;
  }) => Promise<GitHubTokenResolution>;
  readonly sleep: (milliseconds: Milliseconds) => Promise<void>;
  readonly now: () => EpochMilliseconds;
};

const MAX_INPUT_BYTES = 2 * 1024 * 1024;
const MAN_TIMEOUT_MS = 2_000;
const GH_TOKEN_TIMEOUT_MS = 4_000;
const SHUTDOWN_MS = 500;
const SMALL_OUTPUT_LIMIT_BYTES = 4_096;

function resolveExecutable(options: {
  readonly name: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly boundary: PathBoundary;
}): ParsedPath | null {
  const rawPath = options.env["PATH"];
  if (rawPath === undefined || rawPath.length === 0) return null;
  const located = Bun.which(options.name, { PATH: rawPath });
  if (located === null) return null;
  try {
    return options.boundary.path(located);
  } catch {
    return null;
  }
}

export function createLiveScreenPorts(): ScreenPorts {
  return {
    fetch: async (url, init) => {
      const response = await fetch(url, init);
      return {
        status: response.status,
        ok: response.ok,
        json: async (): Promise<unknown> => {
          const body: unknown = await response.json();
          return body;
        },
        getHeader: (name) => response.headers.get(name),
        cancel: async (): Promise<void> => {
          await response.body?.cancel();
        },
      };
    },
    readTextFile: (path) => {
      try {
        const stats = statSync(path);
        if (!stats.isFile() || stats.size > MAX_INPUT_BYTES) {
          return { ok: false };
        }
        return { ok: true, text: readFileSync(path, "utf8") };
      } catch {
        return { ok: false };
      }
    },
    readStdin: () => {
      try {
        const text = readFileSync(0, "utf8");
        if (Buffer.byteLength(text, "utf8") > MAX_INPUT_BYTES) {
          return { ok: false };
        }
        return { ok: true, text };
      } catch {
        return { ok: false };
      }
    },
    listPathBinaries: (env) => {
      const binaries = new Set<string>();
      const rawPath = env["PATH"] ?? "";
      for (const folder of rawPath.split(delimiter)) {
        if (folder.length === 0 || !existsSync(folder)) continue;
        try {
          for (const entry of readdirSync(folder)) {
            binaries.add(entry.toLowerCase());
          }
        } catch {
          continue;
        }
      }
      return binaries;
    },
    hasExecutable: (options) => resolveExecutable(options) !== null,
    hasManpage: async (options) => {
      const manExecutable = resolveExecutable({
        name: "man",
        env: options.env,
        boundary: options.boundary,
      });
      if (manExecutable === null) return false;
      for (const section of ["1", "8"]) {
        try {
          const outcome = await options.programs.inspect({
            executable: manExecutable,
            args: ["-w", section, options.name.value],
            timeoutMilliseconds: MAN_TIMEOUT_MS,
            shutdownMilliseconds: SHUTDOWN_MS,
            outputLimitBytes: SMALL_OUTPUT_LIMIT_BYTES,
          });
          if (outcome.exitCode === 0) {
            return true;
          }
        } catch {
          return false;
        }
      }
      return false;
    },
    resolveGitHubToken: async (options) => {
      const direct = options.env["GH_TOKEN"] ?? options.env["GITHUB_TOKEN"];
      if (direct !== undefined && direct.trim().length > 0) {
        return {
          status: "authenticated",
          token: direct.trim(),
          source: "env",
        };
      }
      const ghExecutable = resolveExecutable({
        name: "gh",
        env: options.env,
        boundary: options.boundary,
      });
      if (ghExecutable === null) return { status: "unauthenticated" };
      try {
        const outcome = await options.programs.inspect({
          executable: ghExecutable,
          args: ["auth", "token"],
          timeoutMilliseconds: GH_TOKEN_TIMEOUT_MS,
          shutdownMilliseconds: SHUTDOWN_MS,
          outputLimitBytes: SMALL_OUTPUT_LIMIT_BYTES,
        });
        if (outcome.exitCode === 0 && outcome.stdout.trim().length > 0) {
          return {
            status: "authenticated",
            token: outcome.stdout.trim(),
            source: "gh",
          };
        }
      } catch {
        return { status: "unauthenticated" };
      }
      return { status: "unauthenticated" };
    },
    sleep: async (milliseconds) => {
      await delay(milliseconds.value);
    },
    now: () => makeEpochMilliseconds(Date.now()),
  };
}
