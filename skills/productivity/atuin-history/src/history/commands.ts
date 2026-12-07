import { command } from "agent-cli-kernel";
import { SUCCESS_UNCHANGED, readOnlyEffects } from "../causes.ts";
import { readHistory } from "./read.ts";
import type { PathBoundary, ReadHistoryDeadlines } from "./read.ts";
import type { HistoryEntry, HistoryReadRequest } from "./rules.ts";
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

const BASE_HISTORY_OPTIONS = [
  {
    name: "--limit",
    aliases: [],
    summary: "Maximum history entries to return (1 to 50).",
    required: false,
    repeatable: false,
    value: { kind: "integer", minimum: 1, maximum: 50 },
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
        {
          kind: "recent",
          limit: input["--limit"] ?? DEFAULT_LIMIT,
          after: input["--after"],
          before: input["--before"],
          shell: input["--shell"],
        },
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
        {
          kind: "search",
          query: input.query,
          limit: input["--limit"] ?? DEFAULT_LIMIT,
          after: input["--after"],
          before: input["--before"],
          shell: input["--shell"],
        },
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
