import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { GitRunner } from "./git-commits.ts";
import type { RecordFiles } from "./record-log.ts";
import { nodeRecordFiles } from "./record-log.ts";
import type { RepositoryRef, SessionRef } from "./use-record.ts";
import { repositoryId, sessionId } from "./use-record.ts";

type Environment = Readonly<Record<string, string | undefined>>;

export type StateRoot =
  | {
      readonly ok: true;
      readonly root: string;
      readonly source:
        | "NATHANVALE_SKILLS_STATE_HOME"
        | "XDG_STATE_HOME"
        | "HOME";
    }
  | {
      readonly ok: false;
      readonly variable: "NATHANVALE_SKILLS_STATE_HOME" | "HOME";
      readonly detail: string;
    };

const suiteFolder = "nathanvale-skills";

function absolute(value: string | undefined): string | null {
  return value !== undefined && value.length > 0 && isAbsolute(value)
    ? value
    : null;
}

export function resolveStateRoot(env: Environment): StateRoot {
  const explicit = env.NATHANVALE_SKILLS_STATE_HOME;
  if (explicit !== undefined && explicit.length > 0) {
    return isAbsolute(explicit)
      ? { ok: true, root: explicit, source: "NATHANVALE_SKILLS_STATE_HOME" }
      : {
          ok: false,
          variable: "NATHANVALE_SKILLS_STATE_HOME",
          detail: `NATHANVALE_SKILLS_STATE_HOME is ${explicit}, which is not an absolute path.`,
        };
  }
  const xdg = absolute(env.XDG_STATE_HOME);
  if (xdg !== null)
    return { ok: true, root: join(xdg, suiteFolder), source: "XDG_STATE_HOME" };
  const home = absolute(env.HOME);
  if (home === null)
    return {
      ok: false,
      variable: "HOME",
      detail:
        "HOME is unset or relative, and neither NATHANVALE_SKILLS_STATE_HOME nor XDG_STATE_HOME is an absolute path.",
    };
  return {
    ok: true,
    root: join(home, ".local", "state", suiteFolder),
    source: "HOME",
  };
}

export type RecordingOverride =
  | { readonly kind: "unset" }
  | { readonly kind: "on" }
  | { readonly kind: "off" }
  | { readonly kind: "invalid"; readonly raw: string };

const recordingVariable = "NATHANVALE_SKILLS_RECORDING";

export function recordingFrom(env: Environment): RecordingOverride {
  const raw = env[recordingVariable];
  if (raw === undefined || raw === "") return { kind: "unset" };
  if (raw === "on") return { kind: "on" };
  if (raw === "off") return { kind: "off" };
  return { kind: "invalid", raw };
}

const sessionVariable = "CLAUDE_CODE_SESSION_ID";
const baseVariable = "NATHANVALE_SKILLS_BASE";
const skillsDirVariable = "NATHANVALE_SKILLS_DIR";

export function baseFrom(env: Environment): string | null {
  const raw = env[baseVariable];
  return raw !== undefined && raw.length > 0 ? raw : null;
}

export function sessionFrom(env: Environment): SessionRef {
  const raw = env[sessionVariable];
  if (raw === undefined) return { kind: "unknown" };
  const id = sessionId(raw);
  return id.ok ? { kind: "known", id: id.value } : { kind: "unknown" };
}

function gitFolder(start: string): string | null {
  let folder = resolve(start);
  for (;;) {
    const candidate = join(folder, ".git");
    if (existsSync(candidate)) {
      if (statSync(candidate).isDirectory()) return candidate;
      const pointer = /^gitdir: (.+)$/m.exec(readFileSync(candidate, "utf8"));
      return pointer?.[1] === undefined
        ? null
        : resolve(folder, pointer[1].trim());
    }
    const parent = dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}

function commonFolder(gitDir: string): string {
  const pointer = join(gitDir, "commondir");
  return existsSync(pointer)
    ? resolve(gitDir, readFileSync(pointer, "utf8").trim())
    : gitDir;
}

function originUrl(config: string): string | null {
  const section = /^\[remote "origin"\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(
    config,
  )?.[1];
  return section === undefined
    ? null
    : (/^\s*url\s*=\s*(\S+)\s*$/m.exec(section)?.[1] ?? null);
}

const remoteUrlPattern =
  /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]+\/|[^\s@/]+@[^\s:/]+:)(\S+?)(?:\.git)?\/?$/i;

function remotePath(url: string): string | undefined {
  const segments = remoteUrlPattern.exec(url)?.[1]?.split("/");
  return segments?.length === 2 ? segments.join("/") : undefined;
}

export function repositoryAt(cwd: string): RepositoryRef {
  try {
    const gitDir = gitFolder(cwd);
    if (gitDir === null) return { kind: "unknown" };
    const config = join(commonFolder(gitDir), "config");
    const url = existsSync(config)
      ? originUrl(readFileSync(config, "utf8"))
      : null;
    const tail = url === null ? undefined : remotePath(url);
    const id = tail === undefined ? null : repositoryId(tail);
    return id?.ok === true
      ? { kind: "known", id: id.value }
      : { kind: "unknown" };
  } catch {
    return { kind: "unknown" };
  }
}

function binaryFrom(env: Environment, name: string): string | null {
  return env.PATH === undefined
    ? Bun.which(name)
    : Bun.which(name, { PATH: env.PATH });
}

export type Host = {
  readonly stateRoot: StateRoot;
  readonly skillsDir: string | null;
  readonly recording: RecordingOverride;
  readonly session: SessionRef;
  readonly repository: RepositoryRef;
  readonly cwd: string;
  readonly base: string | null;
  readonly gitPath: string | null;
  readonly envPath: string | null;
  readonly git?: GitRunner;
  readonly gitFor?: (repo: string) => GitRunner;
  readonly now: () => Date;
  readonly newId: () => string;
  readonly runtimeVersion: string;
  readonly files: RecordFiles;
};

export function hostFrom(
  env: Environment,
  cwd: string,
  runtimeVersion: string,
): Host {
  return {
    stateRoot: resolveStateRoot(env),
    skillsDir: absolute(env[skillsDirVariable]),
    recording: recordingFrom(env),
    session: sessionFrom(env),
    repository: repositoryAt(cwd),
    cwd,
    base: baseFrom(env),
    gitPath: binaryFrom(env, "git"),
    envPath: binaryFrom(env, "env"),
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
    runtimeVersion,
    files: nodeRecordFiles,
  };
}
