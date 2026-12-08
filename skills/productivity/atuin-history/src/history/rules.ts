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

export type HistoryScope =
  | "global"
  | "host"
  | "workspace"
  | "directory"
  | "session";

export type LocationContext = {
  readonly cwdSpellings: readonly string[];
  readonly workspaceRootSpellings: readonly string[];
  readonly entryRealPaths?: ReadonlyMap<string, string> | undefined;
};

export type HistoryReadBase = {
  readonly limit: number;
  readonly scope?: HistoryScope | undefined;
  readonly author?: string | undefined;
  readonly failed?: boolean | undefined;
  readonly offset?: number | undefined;
  readonly after?: string | undefined;
  readonly before?: string | undefined;
  readonly shell?: string | undefined;
};

export type HistoryReadRequest =
  | (HistoryReadBase & { readonly kind: "recent" })
  | (HistoryReadBase & { readonly kind: "search"; readonly query: string });

type AtuinProgramObservation = {
  readonly exitCode: number | null;
  readonly terminationConfirmed: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly signal: string | null;
  readonly outputTruncated: boolean;
  readonly locationContext?: LocationContext | undefined;
};

export type AtuinClassificationOutcome =
  | { readonly ok: true; readonly entries: readonly HistoryEntry[] }
  | { readonly ok: false; readonly kind: "timeout" }
  | {
      readonly ok: false;
      readonly kind: "signal";
      readonly signal: string | null;
    }
  | { readonly ok: false; readonly kind: "unconfirmed" }
  | { readonly ok: false; readonly kind: "output-truncated" }
  | {
      readonly ok: false;
      readonly kind: "search-failed";
      readonly exitCode: number;
    }
  | { readonly ok: false; readonly kind: "malformed-output" };

const KNOWN_SHELLS: ReadonlyMap<string, HistoryShell> = new Map([
  ["zsh", "zsh"],
  ["bash", "bash"],
  ["fish", "fish"],
  ["nu", "nu"],
  ["xonsh", "xonsh"],
]);

const ENV_ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*=.*/;
const PROGRAM_ALLOW_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/;
const LONG_OPTION_PATTERN = /^(--[A-Za-z0-9][A-Za-z0-9-]*)(?:=|$)/;
const SHORT_OPTION_PATTERN = /^-[A-Za-z]$/;

type TokenizeState = {
  readonly tokens: string[];
  token: string;
  hasToken: boolean;
  quote: "'" | '"' | undefined;
  escaped: boolean;
};

function flushToken(state: TokenizeState): void {
  if (state.hasToken) {
    state.tokens.push(state.token);
    state.token = "";
    state.hasToken = false;
  }
}

function advanceTokenize(state: TokenizeState, character: string): void {
  if (state.escaped) {
    state.token += character;
    state.hasToken = true;
    state.escaped = false;
    return;
  }
  if (character === "\\" && state.quote !== "'") {
    state.escaped = true;
    state.hasToken = true;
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
    state.hasToken = true;
    return;
  }
  if (/\s/.test(character)) {
    flushToken(state);
    return;
  }
  state.token += character;
  state.hasToken = true;
}

function tokenizeCommand(command: string): readonly string[] {
  const state: TokenizeState = {
    tokens: [],
    token: "",
    hasToken: false,
    quote: undefined,
    escaped: false,
  };
  for (const character of command) {
    advanceTokenize(state, character);
  }
  if (state.escaped) {
    state.token += "\\";
    state.hasToken = true;
  }
  flushToken(state);
  return state.tokens;
}

function extractOptionNames(
  argumentTokens: readonly string[],
): readonly string[] {
  const optionNames: string[] = [];
  const seenOptions = new Set<string>();

  for (const token of argumentTokens) {
    if (token === "--") {
      break;
    }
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

  return optionNames;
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

  return {
    program,
    optionNames: extractOptionNames(argumentTokens),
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
  const outcome: HistoryOutcome =
    rawExit === 0
      ? "success"
      : rawExit === -1
        ? "running"
        : rawExit > 0
          ? "failure"
          : "unknown";
  return { exit: rawExit, outcome };
}

function normalizeDurationMs(
  rawDurationNs: unknown,
  exit: number | null,
): number | null {
  if (
    exit === -1 ||
    typeof rawDurationNs !== "number" ||
    !Number.isFinite(rawDurationNs) ||
    rawDurationNs < 0
  ) {
    return null;
  }
  const rounded = Math.round(rawDurationNs / 1_000_000);
  return rounded === 0 ? 0 : rounded;
}

function normalizeAuthor(rawAuthorKind: unknown): HistoryAuthor {
  return rawAuthorKind === "user" || rawAuthorKind === "agent"
    ? rawAuthorKind
    : "unknown";
}

function normalizeShell(rawShell: unknown): HistoryShell {
  return typeof rawShell === "string"
    ? (KNOWN_SHELLS.get(rawShell) ?? "<other>")
    : "<other>";
}

type SessionResolution =
  | { readonly ok: true; readonly sessionId: string }
  | { readonly ok: false; readonly kind: "session-required" };

export function resolveSession(
  envSession: string | undefined,
  scope: HistoryScope,
): SessionResolution {
  if (envSession !== undefined && envSession.length > 0) {
    return { ok: true, sessionId: envSession };
  }
  if (scope === "session") {
    return { ok: false, kind: "session-required" };
  }
  return { ok: true, sessionId: crypto.randomUUID() };
}

function normalizeLocationPath(rawPath: string): string {
  const isAbsolute = rawPath.startsWith("/");
  const stack: string[] = [];
  for (const segment of rawPath.split("/")) {
    if (segment.length === 0 || segment === ".") {
      continue;
    }
    if (segment === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") {
        stack.pop();
      } else if (!isAbsolute) {
        stack.push("..");
      }
    } else {
      stack.push(segment);
    }
  }
  return isAbsolute
    ? `/${stack.join("/")}`
    : stack.length === 0
      ? "."
      : stack.join("/");
}

function isInsideRoot(options: {
  readonly entryPath: string;
  readonly rootPath: string;
}): boolean {
  if (options.entryPath === options.rootPath) {
    return true;
  }
  return options.rootPath === "/"
    ? options.entryPath.startsWith("/")
    : options.entryPath.startsWith(`${options.rootPath}/`);
}

function matchesAnyCwd(
  candidates: readonly string[],
  cwdSpellings: readonly string[],
): boolean {
  return cwdSpellings.some(
    (spelling) =>
      spelling.length > 0 &&
      candidates.includes(normalizeLocationPath(spelling)),
  );
}

function matchesAnyWorkspaceRoot(
  candidates: readonly string[],
  workspaceRootSpellings: readonly string[],
): boolean {
  return workspaceRootSpellings.some(
    (spelling) =>
      spelling.length > 0 &&
      candidates.some((entryPath) =>
        isInsideRoot({ entryPath, rootPath: normalizeLocationPath(spelling) }),
      ),
  );
}

function classifyLocation(
  entryCwd: unknown,
  context: LocationContext | undefined,
): LocationMarker {
  if (typeof entryCwd !== "string" || entryCwd.length === 0 || !context) {
    return "unknown";
  }
  const resolved = context.entryRealPaths?.get(entryCwd);
  const candidates =
    resolved !== undefined && resolved.length > 0
      ? [normalizeLocationPath(entryCwd), normalizeLocationPath(resolved)]
      : [normalizeLocationPath(entryCwd)];
  if (matchesAnyCwd(candidates, context.cwdSpellings)) {
    return "directory";
  }
  return matchesAnyWorkspaceRoot(candidates, context.workspaceRootSpellings)
    ? "workspace"
    : "elsewhere";
}

function resolveAuthorArg(author: string | undefined): string {
  if (author === undefined || author === "user") {
    return "$all-user";
  }
  return author === "agent" ? "$all-agent" : author;
}

export function buildHistoryArgv(
  request: HistoryReadRequest,
): readonly string[] {
  const argv: string[] = [
    "search",
    "--style",
    "ndjson",
    "--search-mode",
    "fulltext",
    "--filter-mode",
    request.scope ?? "global",
    "--author",
    resolveAuthorArg(request.author),
    "--limit",
    String(request.limit),
  ];
  if (request.offset !== undefined && request.offset > 0) {
    argv.push("--offset", String(request.offset));
  }
  if (request.failed === true) {
    argv.push("--exclude-exit=0", "--exclude-exit=-1");
  }
  if (request.kind === "recent") {
    argv.push("--include-duplicates");
  }
  if (request.after !== undefined) {
    argv.push("--after", request.after);
  }
  if (request.before !== undefined) {
    argv.push("--before", request.before);
  }
  if (request.shell !== undefined) {
    argv.push("--shell", request.shell);
  }
  if (request.kind === "search") {
    argv.push("--", request.query);
  }
  return argv;
}

function readOwnField(record: object, key: string): unknown {
  return Object.hasOwn(record, key) ? Reflect.get(record, key) : undefined;
}

type ParseNdjsonOutcome =
  | { readonly ok: true; readonly entries: readonly HistoryEntry[] }
  | { readonly ok: false };

export function parseNdjsonEntries(
  stdout: string,
  locationContext?: LocationContext,
): ParseNdjsonOutcome {
  if (stdout.length === 0) {
    return { ok: true, entries: [] };
  }
  if (!stdout.endsWith("\n")) {
    return { ok: false };
  }
  const entries: HistoryEntry[] = [];

  for (const line of stdout.slice(0, -1).split("\n")) {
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
    const rawCommand = readOwnField(parsed, "command");
    const rawTimestamp = readOwnField(parsed, "timestamp");
    if (typeof rawCommand !== "string" || typeof rawTimestamp !== "string") {
      return { ok: false };
    }
    const { exit, outcome } = normalizeExitAndOutcome(
      readOwnField(parsed, "exit"),
    );
    entries.push({
      time: rawTimestamp,
      exit,
      outcome,
      durationMs: normalizeDurationMs(
        readOwnField(parsed, "duration_ns"),
        exit,
      ),
      author: normalizeAuthor(readOwnField(parsed, "author_kind")),
      shell: normalizeShell(readOwnField(parsed, "shell")),
      location: classifyLocation(readOwnField(parsed, "cwd"), locationContext),
      ...commandShape(rawCommand),
    });
  }

  return { ok: true, entries };
}

export function classifyAtuinOutput(
  observation: AtuinProgramObservation,
): AtuinClassificationOutcome {
  if (observation.timedOut) {
    return { ok: false, kind: "timeout" };
  }
  if (observation.exitCode === null) {
    return { ok: false, kind: "signal", signal: observation.signal };
  }
  if (!observation.terminationConfirmed) {
    return { ok: false, kind: "unconfirmed" };
  }
  if (observation.outputTruncated) {
    return { ok: false, kind: "output-truncated" };
  }
  if (observation.exitCode === 0) {
    const parsed = parseNdjsonEntries(
      observation.stdout,
      observation.locationContext,
    );
    return parsed.ok
      ? { ok: true, entries: parsed.entries }
      : { ok: false, kind: "malformed-output" };
  }
  if (
    observation.exitCode === 1 &&
    observation.stdout.length === 0 &&
    observation.stderr.length === 0
  ) {
    return { ok: true, entries: [] };
  }
  return {
    ok: false,
    kind: "search-failed",
    exitCode: observation.exitCode,
  };
}
