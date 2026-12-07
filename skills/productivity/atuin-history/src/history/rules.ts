type HistoryOutcome = "success" | "failure" | "running" | "unknown";

type HistoryAuthor = "user" | "agent" | "unknown";

type HistoryShell = "zsh" | "bash" | "fish" | "nu" | "xonsh" | "<other>";

type LocationMarker = "directory" | "workspace" | "elsewhere" | "unknown";

type CommandShape = {
  readonly program: string;
  readonly optionNames: readonly string[];
  readonly argumentCount: number;
};

export type HistoryEntry = {
  readonly time: string;
  readonly exit: number | null;
  readonly outcome: HistoryOutcome;
  readonly durationMs: number | null;
  readonly author: HistoryAuthor;
  readonly shell: HistoryShell;
  readonly location: LocationMarker;
  readonly program: string;
  readonly optionNames: readonly string[];
  readonly argumentCount: number;
};

export type RecentRequest = {
  readonly limit: number;
  readonly after?: string | undefined;
  readonly before?: string | undefined;
  readonly shell?: string | undefined;
};

const KNOWN_SHELLS: Readonly<Record<string, HistoryShell>> = {
  zsh: "zsh",
  bash: "bash",
  fish: "fish",
  nu: "nu",
  xonsh: "xonsh",
};

const ENV_ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*=.*/;
const PROGRAM_ALLOW_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/;
const LONG_OPTION_PATTERN = /^(--[A-Za-z0-9][A-Za-z0-9-]*)(?:=.*)?$/;
const SHORT_OPTION_PATTERN = /^-[A-Za-z]$/;

type TokenizeState = {
  readonly tokens: string[];
  token: string;
  quote: "'" | '"' | undefined;
  escaped: boolean;
};

function flushToken(state: TokenizeState): void {
  if (state.token !== "") {
    state.tokens.push(state.token);
    state.token = "";
  }
}

function advanceTokenize(state: TokenizeState, character: string): void {
  if (state.escaped) {
    state.token += character;
    state.escaped = false;
    return;
  }
  if (character === "\\" && state.quote !== "'") {
    state.escaped = true;
    return;
  }
  if (state.quote !== undefined) {
    if (character === state.quote) {
      state.quote = undefined;
    } else {
      state.token += character;
    }
    return;
  }
  if (character === "'" || character === '"') {
    state.quote = character;
    return;
  }
  if (/\s/.test(character)) {
    flushToken(state);
    return;
  }
  state.token += character;
}

function tokenizeCommand(command: string): readonly string[] {
  const state: TokenizeState = {
    tokens: [],
    token: "",
    quote: undefined,
    escaped: false,
  };
  for (const character of command) {
    advanceTokenize(state, character);
  }
  if (state.escaped) {
    state.token += "\\";
  }
  flushToken(state);
  return state.tokens;
}

function commandShape(command: string): CommandShape {
  const tokens = tokenizeCommand(command);
  let programIndex = 0;
  while (
    programIndex < tokens.length &&
    ENV_ASSIGNMENT_PATTERN.test(tokens[programIndex] ?? "")
  ) {
    programIndex += 1;
  }

  const rawProgram = tokens[programIndex] ?? "";
  const program = PROGRAM_ALLOW_PATTERN.test(rawProgram)
    ? rawProgram
    : "<other>";
  const argumentTokens = tokens.slice(programIndex + 1);
  const optionNames: string[] = [];
  const seenOptions = new Set<string>();

  for (const token of argumentTokens) {
    const longMatch = LONG_OPTION_PATTERN.exec(token);
    const option =
      longMatch?.[1] !== undefined
        ? longMatch[1]
        : SHORT_OPTION_PATTERN.test(token)
          ? token
          : undefined;
    if (option !== undefined && !seenOptions.has(option)) {
      seenOptions.add(option);
      optionNames.push(option);
    }
  }

  return {
    program,
    optionNames,
    argumentCount: argumentTokens.length,
  };
}

function normalizeExitAndOutcome(rawExit: unknown): {
  readonly exit: number | null;
  readonly outcome: HistoryOutcome;
} {
  if (typeof rawExit !== "number" || !Number.isInteger(rawExit)) {
    return { exit: null, outcome: "unknown" };
  }
  if (rawExit === 0) {
    return { exit: 0, outcome: "success" };
  }
  if (rawExit === -1) {
    return { exit: -1, outcome: "running" };
  }
  if (rawExit > 0) {
    return { exit: rawExit, outcome: "failure" };
  }
  return { exit: rawExit, outcome: "unknown" };
}

function normalizeDurationMs(
  rawDurationNs: unknown,
  exit: number | null,
): number | null {
  if (exit === -1) {
    return null;
  }
  if (
    typeof rawDurationNs !== "number" ||
    !Number.isFinite(rawDurationNs) ||
    rawDurationNs < 0
  ) {
    return null;
  }
  return Math.round(rawDurationNs / 1_000_000);
}

function normalizeAuthor(
  rawAuthorKind: unknown,
  requestedAuthor: string,
): HistoryAuthor {
  if (rawAuthorKind === "user") {
    return "user";
  }
  if (rawAuthorKind === "agent") {
    return "agent";
  }
  if (rawAuthorKind === null && requestedAuthor === "user") {
    return "user";
  }
  return "unknown";
}

function normalizeShell(rawShell: unknown): HistoryShell {
  if (typeof rawShell !== "string") {
    return "<other>";
  }
  return KNOWN_SHELLS[rawShell] ?? "<other>";
}

function splitPathSegments(pathText: string): readonly string[] {
  return pathText.split("/").filter((segment) => segment.length > 0);
}

function isSameSegments(
  left: readonly string[],
  right: readonly string[],
): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function isWithinSegments(
  candidate: readonly string[],
  root: readonly string[],
): boolean {
  if (root.length === 0 || candidate.length < root.length) return false;
  for (let index = 0; index < root.length; index += 1) {
    if (candidate[index] !== root[index]) return false;
  }
  return true;
}

function classifyLocation(
  entryCwd: unknown,
  currentCwd: string,
  workspaceRoot: string | null,
): LocationMarker {
  if (typeof entryCwd !== "string" || entryCwd.length === 0) {
    return "unknown";
  }
  const entrySegments = splitPathSegments(entryCwd);
  const currentSegments = splitPathSegments(currentCwd);
  if (isSameSegments(entrySegments, currentSegments)) {
    return "directory";
  }
  if (
    workspaceRoot !== null &&
    isWithinSegments(entrySegments, splitPathSegments(workspaceRoot))
  ) {
    return "workspace";
  }
  return "elsewhere";
}

export function resolveSessionId(
  envSession: string | undefined,
  generateUuid: () => string,
): string {
  if (envSession !== undefined && envSession.length > 0) {
    return envSession;
  }
  return generateUuid();
}

export function buildRecentArgv(request: RecentRequest): readonly string[] {
  const argv: string[] = [
    "search",
    "--style",
    "ndjson",
    "--search-mode",
    "fulltext",
    "--filter-mode",
    "global",
    "--author",
    "$all-user",
    "--limit",
    String(request.limit),
    "--include-duplicates",
  ];
  if (request.after !== undefined) {
    argv.push("--after", request.after);
  }
  if (request.before !== undefined) {
    argv.push("--before", request.before);
  }
  if (request.shell !== undefined) {
    argv.push("--shell", request.shell);
  }
  return argv;
}

type ParseNdjsonOutcome =
  | { readonly ok: true; readonly entries: readonly HistoryEntry[] }
  | { readonly ok: false };

export function parseNdjsonEntries(
  stdout: string,
  options: {
    readonly currentCwd: string;
    readonly workspaceRoot: string | null;
    readonly requestedAuthor: string;
  },
): ParseNdjsonOutcome {
  if (stdout.length === 0) {
    return { ok: true, entries: [] };
  }
  if (!stdout.endsWith("\n")) {
    return { ok: false };
  }
  const lines = stdout.slice(0, -1).split("\n");
  const entries: HistoryEntry[] = [];

  for (const line of lines) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return { ok: false };
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return { ok: false };
    }
    const rawCommand: unknown = Reflect.get(parsed, "command");
    const rawTimestamp: unknown = Reflect.get(parsed, "timestamp");
    if (typeof rawCommand !== "string" || typeof rawTimestamp !== "string") {
      return { ok: false };
    }
    const rawExit: unknown = Reflect.get(parsed, "exit");
    const rawDurationNs: unknown = Reflect.get(parsed, "duration_ns");
    const rawAuthorKind: unknown = Reflect.get(parsed, "author_kind");
    const rawShell: unknown = Reflect.get(parsed, "shell");
    const rawCwd: unknown = Reflect.get(parsed, "cwd");

    const { exit, outcome } = normalizeExitAndOutcome(rawExit);
    const shape = commandShape(rawCommand);
    entries.push({
      time: rawTimestamp,
      exit,
      outcome,
      durationMs: normalizeDurationMs(rawDurationNs, exit),
      author: normalizeAuthor(rawAuthorKind, options.requestedAuthor),
      shell: normalizeShell(rawShell),
      location: classifyLocation(
        rawCwd,
        options.currentCwd,
        options.workspaceRoot,
      ),
      program: shape.program,
      optionNames: shape.optionNames,
      argumentCount: shape.argumentCount,
    });
  }

  return { ok: true, entries };
}
