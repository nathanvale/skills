import { afterAll, afterEach, beforeAll, expect } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  repositoryRoot as workspaceRoot,
  testFolder,
} from "@repo/test-support";

interface HookResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

interface CommandHook {
  type: string;
  command: string;
  timeout: number;
}

interface HookMatcherGroup {
  matcher: string;
  hooks: CommandHook[];
}

interface HooksFile {
  hooks: Record<string, HookMatcherGroup[]>;
}

interface RosteredHome {
  home: string;
  stateFolder: string;
}

export const repositoryRoot = workspaceRoot();
export const launcherFolder = join(
  repositoryRoot,
  "hooks",
  "coordinator",
  "reground",
);
export const launcherName = "reground.sh";
export const launcher = join(launcherFolder, launcherName);
const logicRelativePath = join(
  "hooks/coordinator/reground/dist",
  "reground.mjs",
);
export const bunDirectory = dirname(process.execPath);
const systemShellFolder = "/bin";
export const systemShell = join(systemShellFolder, "sh");
export const trustedPath = `${bunDirectory}:${systemShellFolder}`;
const hookOutputByteLimit = 1500;
export const stateFolderLengthLimit = 256;
export const defaultStateFolderSegments = [
  "my-agent-dojo",
  "agent-coordination",
];

export const SESSION_ID = "11111111-2222-4333-8444-555555555555";
export const COORDINATOR_FOLDER = "example-coordinator";
export const ROSTER_LINE = `${COORDINATOR_FOLDER}\n`;

export function handWrittenNamedRegroundTextOracle(
  stateFolder: string,
  folder: string = COORDINATOR_FOLDER,
): string {
  return `Coordinator reground: your context was just compacted. This session is registered as a coordinator (${folder}).

Do no merge, push, post or other gated act until all four steps are done:
1. Reread STANDING-ORDERS.md and WORKING-INSTRUCTIONS.md in ${stateFolder} in full, and state the map's version you read. Before any merge ruling or merge, read rules/merging.md.
2. Reread your own unit state in ${stateFolder}/${folder}/ and the last rows of its decisions.tsv.
3. Confirm each unit against GitHub and git. The summary above is a note, not proof.
4. Send the Super Coordinator one message with your rules version and each unit's state.
If a message arrives before step 4, say in one line that you are regrounding, finish steps 1 and 2, then act on it.`;
}

export function handWrittenSuperCoordinatorRegroundTextOracle(
  stateFolder: string,
): string {
  return `Coordinator reground: your context was just compacted. This session is registered as a coordinator (super-coordinator).

Do no merge, push, post or other gated act until all four steps are done:
1. Reread STANDING-ORDERS.md and WORKING-INSTRUCTIONS.md in ${stateFolder} in full, and state the map's version you read. Before any merge ruling or merge, read rules/merging.md.
2. Reread your own unit state in ${stateFolder}/super-coordinator/ and the last rows of its decisions.tsv.
3. Confirm each unit against GitHub and git. The summary above is a note, not proof.
4. Write your rules version and each unit's state in STATE.md.
If a message arrives before step 4, say in one line that you are regrounding, finish steps 1 and 2, then act on it.`;
}

export function handWrittenGenericRegroundTextOracle(
  stateFolder: string,
): string {
  return `Coordinator reground: your context was just compacted. This session is registered as a coordinator.

Do no merge, push, post or other gated act until all four steps are done:
1. Reread STANDING-ORDERS.md and WORKING-INSTRUCTIONS.md in ${stateFolder} in full, and state the map's version you read. Before any merge ruling or merge, read rules/merging.md.
2. Reread your own unit state in your coordinator folder under ${stateFolder}/ and the last rows of its decisions.tsv.
3. Confirm each unit against GitHub and git. The summary above is a note, not proof.
4. Send the Super Coordinator one message with your rules version and each unit's state.
If a message arrives before step 4, say in one line that you are regrounding, finish steps 1 and 2, then act on it.`;
}

const temporaryDirectories: string[] = [];
let transcriptFolder = "";

export function useRegroundFolders(): void {
  beforeAll(() => {
    transcriptFolder = testFolder("compaction-reground-transcripts-");
  });

  afterAll(() => {
    rmSync(transcriptFolder, { recursive: true, force: true });
  });

  afterEach(() => {
    while (temporaryDirectories.length > 0) {
      const directory = temporaryDirectories.pop();
      if (directory) {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  });
}

export function makeDirectory(): string {
  const directory = testFolder("compaction-reground-");
  temporaryDirectories.push(directory);
  return directory;
}

export function handWrittenDefaultStateFolder(home: string): string {
  return join(home, ".local", "state", ...defaultStateFolderSegments);
}

export function rosterFolderIn(stateFolder: string): string {
  return join(stateFolder, "coordinator-roster");
}

function writeRoster(
  directory: string,
  sessionId: string,
  content: string,
): string {
  const entry = join(directory, sessionId);
  mkdirSync(dirname(entry), { recursive: true });
  writeFileSync(entry, content);
  return entry;
}

export function writeStateRoster(
  stateFolder: string,
  content: string = ROSTER_LINE,
  sessionId: string = SESSION_ID,
): string {
  return writeRoster(rosterFolderIn(stateFolder), sessionId, content);
}

export function homeWithRoster(
  content: string,
  sessionId: string = SESSION_ID,
): RosteredHome {
  const home = makeDirectory();
  const stateFolder = handWrittenDefaultStateFolder(home);
  writeStateRoster(stateFolder, content, sessionId);
  return { home, stateFolder };
}

export function stateFolderOfLength(length: number): string {
  let folder = makeDirectory();
  while (length - folder.length > 201) {
    folder = join(folder, "s".repeat(100));
  }
  folder = join(folder, "s".repeat(length - folder.length - 1));
  mkdirSync(folder, { recursive: true });
  return folder;
}

function finished(child: {
  exitCode: number | null;
  stdout: Uint8Array;
  stderr: Uint8Array;
}): HookResult {
  return {
    exitCode: child.exitCode ?? -1,
    stdout: new TextDecoder().decode(child.stdout),
    stderr: new TextDecoder().decode(child.stderr),
  };
}

export function runHook(
  input: string,
  env: Record<string, string>,
  cwd: string = process.cwd(),
  argv: string[] = [systemShell, launcher],
): HookResult {
  const child = Bun.spawnSync(argv, {
    cwd,
    env: { PATH: bunDirectory, ...env },
    stdin: new TextEncoder().encode(input),
    stdout: "pipe",
    stderr: "pipe",
  });
  return finished(child);
}

export function transcriptPath(...segments: string[]): string {
  return join(transcriptFolder, "projects", "demo", ...segments);
}

export function compactInput(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    hook_event_name: "SessionStart",
    source: "compact",
    session_id: SESSION_ID,
    transcript_path: transcriptPath(`${SESSION_ID}.jsonl`),
    ...overrides,
  });
}

export function expectSilence(result: HookResult): void {
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
}

export function expectRegroundText(result: HookResult, expected: string): void {
  expect(result.exitCode).toBe(0);
  expect(result.stderr).toBe("");

  const lines = result.stdout.split("\n");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toBe("");
  expect(Buffer.byteLength(lines[0] ?? "")).toBeLessThan(hookOutputByteLimit);
  expect(JSON.parse(lines[0] ?? "")).toEqual({
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: expected,
    },
  });
}

function readJsonObject(path: string): object {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Expected JSON object in ${path}`);
  }
  return parsed;
}

function decodeCommandHook(raw: unknown): CommandHook {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("Expected command hook object");
  }
  const type: unknown = Reflect.get(raw, "type");
  const command: unknown = Reflect.get(raw, "command");
  const timeout: unknown = Reflect.get(raw, "timeout");
  if (
    typeof type !== "string" ||
    typeof command !== "string" ||
    typeof timeout !== "number"
  ) {
    throw new Error("Malformed command hook");
  }
  return { type, command, timeout };
}

function decodeMatcherGroup(raw: unknown): HookMatcherGroup {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("Expected hook matcher group object");
  }
  const matcher: unknown = Reflect.get(raw, "matcher");
  const hooks: unknown = Reflect.get(raw, "hooks");
  if (typeof matcher !== "string" || !Array.isArray(hooks)) {
    throw new Error("Malformed hook matcher group");
  }
  return { matcher, hooks: hooks.map(decodeCommandHook) };
}

export function declaredHooks(): HooksFile {
  const manifest = readJsonObject(
    join(repositoryRoot, ".claude-plugin", "plugin.json"),
  );
  expect(manifest).toMatchObject({ hooks: "./hooks/claude/hooks.json" });
  const hooksPath: unknown = Reflect.get(manifest, "hooks");
  if (typeof hooksPath !== "string") {
    throw new Error("Expected string hooks path in plugin manifest");
  }
  const parsed = readJsonObject(join(repositoryRoot, hooksPath));
  const rawHooks: unknown = Reflect.get(parsed, "hooks");
  if (
    typeof rawHooks !== "object" ||
    rawHooks === null ||
    Array.isArray(rawHooks)
  ) {
    throw new Error("Expected hooks map in hooks.json");
  }
  const hooks: Record<string, HookMatcherGroup[]> = {};
  for (const [event, groups] of Object.entries(rawHooks)) {
    if (!Array.isArray(groups)) {
      throw new Error(`Expected matcher group array for ${event}`);
    }
    hooks[event] = groups.map(decodeMatcherGroup);
  }
  return { hooks };
}

export function declaredCommand(): string {
  return declaredHooks().hooks.SessionStart?.[0]?.hooks[0]?.command ?? "";
}

export function runDeclaredCommand(
  pluginRoot: string,
  env: Record<string, string>,
  project: string = makeDirectory(),
): HookResult {
  return runHook(
    compactInput(),
    {
      PATH: trustedPath,
      CLAUDE_PLUGIN_ROOT: pluginRoot,
      ...env,
    },
    project,
    [systemShell, "-c", declaredCommand()],
  );
}

export function copiedPluginLauncher(): { pluginRoot: string; copied: string } {
  const pluginRoot = makeDirectory();
  copyPluginWithoutExecutableBits(pluginRoot);
  return {
    pluginRoot,
    copied: join(pluginRoot, "hooks", "coordinator", "reground", launcherName),
  };
}

export function copyPluginWithoutExecutableBits(pluginRoot: string): void {
  for (const relative of [
    join("hooks", "coordinator", "reground", launcherName),
    logicRelativePath,
  ]) {
    const copy = join(pluginRoot, relative);
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(join(repositoryRoot, relative), copy);
    chmodSync(copy, 0o644);
  }
}
