import { command } from "agent-cli-kernel";
import { SUCCESS_UNCHANGED, readOnlyEffects } from "../causes.ts";
import { readHistory } from "./read.ts";
import type { PathBoundary, ReadHistoryDeadlines } from "./read.ts";
import type {
  HistoryEntry,
  HistoryReadBase,
  HistoryReadRequest,
  HistoryScope,
} from "./rules.ts";
import {
  buildRecentStations,
  buildSearchStations,
  refusalForFailure,
} from "./stations.ts";

const SCHEMA_VERSION = 3;
const DEFAULT_LIMIT = 20;

const NON_FLAG_TEXT_VALUE = {
  kind: "string",
  minLength: 1,
  maxLength: 256,
  choices: null,
  pattern: "^[^-].*",
} as const;

const QUERY_ARGUMENT_VALUE = {
  kind: "string",
  minLength: 1,
  maxLength: 512,
  choices: null,
  pattern: null,
} as const;

const SCOPE_CHOICES = [
  "global",
  "host",
  "workspace",
  "directory",
  "session",
] as const satisfies readonly HistoryScope[];

const AUTHOR_VALUE = {
  kind: "string",
  minLength: 1,
  maxLength: 256,
  choices: null,
  pattern: "^[a-z][a-z0-9-]*$",
} as const;

const BASE_HISTORY_OPTIONS = [
  {
    name: "--scope",
    aliases: [],
    summary:
      "Filter history scope (global, host, workspace, directory, session).",
    required: false,
    repeatable: false,
    value: {
      kind: "string",
      minLength: 1,
      maxLength: 16,
      choices: SCOPE_CHOICES,
      pattern: null,
    },
  },
  {
    name: "--author",
    aliases: [],
    summary: "Filter history entries by author (user, agent, or author name).",
    required: false,
    repeatable: false,
    value: AUTHOR_VALUE,
  },
  {
    name: "--failed",
    aliases: [],
    summary: "Return only commands that exited with a non-zero status.",
    required: false,
    repeatable: false,
    value: null,
  },
  {
    name: "--limit",
    aliases: [],
    summary: "Maximum history entries to return (1 to 50).",
    required: false,
    repeatable: false,
    value: { kind: "integer", minimum: 1, maximum: 50 },
  },
  {
    name: "--offset",
    aliases: [],
    summary: "Number of matching history entries to skip (0 to 500).",
    required: false,
    repeatable: false,
    value: { kind: "integer", minimum: 0, maximum: 500 },
  },
  {
    name: "--after",
    aliases: [],
    summary: "Return entries recorded after this date expression.",
    required: false,
    repeatable: false,
    value: NON_FLAG_TEXT_VALUE,
  },
  {
    name: "--before",
    aliases: [],
    summary: "Return entries recorded before this date expression.",
    required: false,
    repeatable: false,
    value: NON_FLAG_TEXT_VALUE,
  },
  {
    name: "--shell",
    aliases: [],
    summary: "Filter history entries by shell name.",
    required: false,
    repeatable: false,
    value: NON_FLAG_TEXT_VALUE,
  },
] as const;

function parseScope(raw: string | undefined): HistoryScope | undefined {
  switch (raw) {
    case undefined:
      return undefined;
    case "global":
    case "host":
    case "workspace":
    case "directory":
    case "session":
      return raw;
    default:
      throw new Error(`Unexpected scope value: ${raw}.`);
  }
}

type BaseHistoryInput = {
  readonly "--scope"?: string | undefined;
  readonly "--author"?: string | undefined;
  readonly "--failed"?: boolean | undefined;
  readonly "--limit"?: number | undefined;
  readonly "--offset"?: number | undefined;
  readonly "--after"?: string | undefined;
  readonly "--before"?: string | undefined;
  readonly "--shell"?: string | undefined;
};

function baseRequestFromInput(input: BaseHistoryInput): HistoryReadBase {
  return {
    scope: parseScope(input["--scope"]),
    author: input["--author"],
    failed: input["--failed"] === true,
    limit: input["--limit"] ?? DEFAULT_LIMIT,
    offset: input["--offset"],
    after: input["--after"],
    before: input["--before"],
    shell: input["--shell"],
  };
}

function serializeEntries(entries: readonly HistoryEntry[]) {
  return entries.map((entry) => ({
    time: entry.time,
    exit: entry.exit,
    outcome: entry.outcome,
    durationMs: entry.durationMs,
    author: entry.author,
    shell: entry.shell,
    location: entry.location,
    program: entry.program,
    optionNames: [...entry.optionNames],
    argumentCount: entry.argumentCount,
  }));
}

type HistoryCommandDeps = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly execArgv: readonly string[];
  readonly deadlines: ReadHistoryDeadlines;
  readonly getBoundary: () => PathBoundary;
};

type SerializedHistoryEntry = ReturnType<typeof serializeEntries>[number];

type FormattedHistoryResult =
  | {
      readonly ok: true;
      readonly message: string;
      readonly data: {
        readonly schemaVersion: typeof SCHEMA_VERSION;
        readonly entries: readonly SerializedHistoryEntry[];
      };
    }
  | {
      readonly ok: false;
      readonly causeCode: ReturnType<typeof refusalForFailure>["causeCode"];
      readonly message: string;
    };

async function executeHistoryCommand(
  request: HistoryReadRequest,
  programs: Parameters<typeof readHistory>[1]["programs"],
  deps: HistoryCommandDeps,
): Promise<FormattedHistoryResult> {
  const outcome = await readHistory(request, {
    programs,
    boundary: deps.getBoundary(),
    env: deps.env,
    cwd: deps.cwd,
    execArgv: deps.execArgv,
    deadlines: deps.deadlines,
  });

  if (!outcome.ok) {
    const refusal = refusalForFailure(outcome);
    return {
      ok: false,
      causeCode: refusal.causeCode,
      message: refusal.message,
    };
  }

  return {
    ok: true,
    message: `${String(outcome.entries.length)} history entries.`,
    data: {
      schemaVersion: SCHEMA_VERSION,
      entries: serializeEntries(outcome.entries),
    },
  };
}

function makeRecentCommand(deps: HistoryCommandDeps) {
  return command({
    identity: "atuin-history.recent",
    route: ["recent"],
    summary: "Read recent local Atuin shell history as command shapes.",
    input: {
      arguments: [],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
      options: BASE_HISTORY_OPTIONS,
    },
    capabilities: { programs: true },
    stations: buildRecentStations(),
    run: async (input, context) => {
      const formatted = await executeHistoryCommand(
        { kind: "recent", ...baseRequestFromInput(input) },
        context.programs,
        deps,
      );
      if (!formatted.ok) {
        return context.result(
          {
            commandIdentity: "atuin-history.recent",
            causeCode: formatted.causeCode,
          },
          {
            message: formatted.message,
            data: null,
            effects: readOnlyEffects,
          },
        );
      }
      return context.result(
        {
          commandIdentity: "atuin-history.recent",
          causeCode: SUCCESS_UNCHANGED,
        },
        {
          message: formatted.message,
          data: formatted.data,
          effects: readOnlyEffects,
        },
      );
    },
  });
}

function makeSearchCommand(deps: HistoryCommandDeps) {
  return command({
    identity: "atuin-history.search",
    route: ["search"],
    summary:
      "Search local Atuin shell history matching a query as command shapes.",
    input: {
      arguments: [
        {
          name: "query",
          summary: "Fulltext query passed to Atuin after --.",
          required: true,
          value: QUERY_ARGUMENT_VALUE,
        },
      ],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
      options: BASE_HISTORY_OPTIONS,
    },
    capabilities: { programs: true },
    stations: buildSearchStations(),
    run: async (input, context) => {
      const formatted = await executeHistoryCommand(
        { kind: "search", query: input.query, ...baseRequestFromInput(input) },
        context.programs,
        deps,
      );
      if (!formatted.ok) {
        return context.result(
          {
            commandIdentity: "atuin-history.search",
            causeCode: formatted.causeCode,
          },
          {
            message: formatted.message,
            data: null,
            effects: readOnlyEffects,
          },
        );
      }
      return context.result(
        {
          commandIdentity: "atuin-history.search",
          causeCode: SUCCESS_UNCHANGED,
        },
        {
          message: formatted.message,
          data: formatted.data,
          effects: readOnlyEffects,
        },
      );
    },
  });
}

export function createRecentCommand(
  deps: HistoryCommandDeps,
): ReturnType<typeof makeRecentCommand> {
  return makeRecentCommand(deps);
}

export function createSearchCommand(
  deps: HistoryCommandDeps,
): ReturnType<typeof makeSearchCommand> {
  return makeSearchCommand(deps);
}
