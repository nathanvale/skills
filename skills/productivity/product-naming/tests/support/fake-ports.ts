import { runInProcess } from "agent-cli-kernel";
import { createProductNamingCli } from "../../src/cli.ts";
import {
  makeEpochMilliseconds,
  makeMilliseconds,
} from "../../src/screen/brands.ts";
import type {
  GitHubTokenResolution,
  HttpResponseLike,
  ScreenPorts,
} from "../../src/screen/ports.ts";

const FIXED_NOW_MS = makeEpochMilliseconds(Date.parse("2026-10-01T00:00:00Z"));

export type FetchCall = {
  readonly url: string;
  readonly method: "GET" | "HEAD";
};

function jsonResponse(options: {
  readonly status: number;
  readonly body: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  readonly onCancel?: () => void;
}): HttpResponseLike {
  return {
    status: options.status,
    ok: options.status >= 200 && options.status < 300,
    json: () => Promise.resolve(options.body),
    getHeader: (name) => options.headers?.[name.toLowerCase()] ?? null,
    cancel: () => {
      options.onCancel?.();
      return Promise.resolve();
    },
  };
}

export function createFakePorts(options: {
  readonly pathBins?: ReadonlySet<string>;
  readonly manPages?: ReadonlySet<string>;
  readonly executables?: ReadonlySet<string>;
  readonly takenUrls?: ReadonlySet<string>;
  readonly rateLimitedUrls?: ReadonlySet<string>;
  readonly githubReposByName?: Readonly<Record<string, readonly unknown[]>>;
  readonly brewFormulas?: readonly unknown[];
  readonly files?: Readonly<Record<string, string>>;
  readonly stdinText?: string | null;
  readonly githubAuth?: GitHubTokenResolution;
  readonly fetchLog?: FetchCall[];
  readonly cancelledUrls?: string[];
}): ScreenPorts {
  const pathBins = options.pathBins ?? new Set<string>();
  const manPages = options.manPages ?? new Set<string>();
  const executables = options.executables ?? new Set<string>(["gh", "man"]);
  const takenUrls = options.takenUrls ?? new Set<string>();
  const rateLimitedUrls = options.rateLimitedUrls ?? new Set<string>();
  const githubReposByName = options.githubReposByName ?? {};
  const brewFormulas = options.brewFormulas ?? [];
  const files = options.files ?? {};
  const githubAuth: GitHubTokenResolution = options.githubAuth ?? {
    status: "authenticated",
    token: "fake-token",
    source: "env",
  };

  return {
    fetch: (url, init) => {
      options.fetchLog?.push({ url, method: init.method });
      const onCancel = (): void => {
        options.cancelledUrls?.push(url);
      };
      if (url.includes("formulae.brew.sh/api/formula.json")) {
        return Promise.resolve(
          jsonResponse({ status: 200, body: brewFormulas, onCancel }),
        );
      }
      if (url.includes("formulae.brew.sh/api/cask.json")) {
        return Promise.resolve(
          jsonResponse({ status: 200, body: [], onCancel }),
        );
      }
      if (url.includes("api.github.com/search/repositories")) {
        const parsed = new URL(url);
        const query = parsed.searchParams.get("q") ?? "";
        const target = query.split("+")[0]?.split(" ")[0] ?? "";
        if (rateLimitedUrls.has(url)) {
          return Promise.resolve(
            jsonResponse({ status: 429, body: {}, onCancel }),
          );
        }
        const items = githubReposByName[target] ?? [];
        return Promise.resolve(
          jsonResponse({
            status: 200,
            body: { total_count: items.length, items },
            onCancel,
          }),
        );
      }
      if (rateLimitedUrls.has(url)) {
        return Promise.resolve(
          jsonResponse({ status: 429, body: {}, onCancel }),
        );
      }
      if (takenUrls.has(url)) {
        return Promise.resolve(
          jsonResponse({ status: 200, body: {}, onCancel }),
        );
      }
      return Promise.resolve(jsonResponse({ status: 404, body: {}, onCancel }));
    },
    readTextFile: (path) => {
      const content = files[path];
      if (content === undefined) return { ok: false };
      return { ok: true, text: content };
    },
    readStdin: () => {
      if (options.stdinText === undefined || options.stdinText === null) {
        return Promise.resolve({ ok: false });
      }
      return Promise.resolve({ ok: true, text: options.stdinText });
    },
    listPathBinaries: () => pathBins,
    hasExecutable: ({ name }) => executables.has(name),
    hasManpage: ({ name }) => Promise.resolve(manPages.has(name.value)),
    resolveGitHubToken: () => Promise.resolve(githubAuth),
    sleep: () => Promise.resolve(),
    now: () => FIXED_NOW_MS,
  };
}

export async function runCli(
  ports: ScreenPorts,
  argv: readonly string[],
  options?: {
    readonly repoSearchDelayMs?: ReturnType<typeof makeMilliseconds>;
  },
): Promise<{
  readonly causeCode: string;
  readonly outcome: string;
  readonly exitCode: number;
  readonly data: unknown;
}> {
  const runtime = createProductNamingCli({
    env: {},
    ports,
    repoSearchDelayMs: options?.repoSearchDelayMs ?? makeMilliseconds(0),
  });
  const execute = runInProcess(runtime.contract, runtime.setup);
  const ran = await execute(argv);
  if (ran.kind !== "envelope") {
    throw new Error(`Expected envelope, got ${ran.kind}.`);
  }
  return ran.envelope.result;
}
