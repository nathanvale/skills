import { command, station } from "agent-cli-kernel";
import {
  SUCCESS_UNCHANGED,
  atuinHistoryCauses,
  readOnlyEffects,
  requiredStationFields,
} from "../causes.ts";
import { readHistory } from "./read.ts";
import type {
  PathBoundary,
  ReadHistoryDeadlines,
  ReadHistoryOutcome,
} from "./read.ts";

const SCHEMA_VERSION = 3;
const DEFAULT_LIMIT = 20;

const NON_FLAG_TEXT_VALUE = {
  kind: "string",
  minLength: 1,
  maxLength: 256,
  choices: null,
  pattern: "^[^-].*",
} as const;

type FailureOutcome = Extract<ReadHistoryOutcome, { readonly ok: false }>;

function refusalForFailure(failure: FailureOutcome): {
  readonly causeCode:
    | "DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED"
    | "DOMAIN_ATUIN_HISTORY_ATUIN_NOT_FOUND"
    | "DOMAIN_ATUIN_HISTORY_ENV_NOT_FOUND"
    | "DOMAIN_ATUIN_HISTORY_TIMEOUT"
    | "DOMAIN_ATUIN_HISTORY_SIGNAL"
    | "DOMAIN_ATUIN_HISTORY_UNCONFIRMED"
    | "DOMAIN_ATUIN_HISTORY_OUTPUT_TRUNCATED"
    | "DOMAIN_ATUIN_HISTORY_SEARCH_FAILED"
    | "DOMAIN_ATUIN_HISTORY_MALFORMED_OUTPUT";
  readonly message: string;
} {
  switch (failure.kind) {
    case "no-env-file-required":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED",
        message: "Refused: invoke Bun with --no-env-file.",
      };
    case "atuin-not-found":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_ATUIN_NOT_FOUND",
        message: "Refused: atuin was not found on PATH.",
      };
    case "env-not-found":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_ENV_NOT_FOUND",
        message: "Refused: env executable was not found.",
      };
    case "timeout":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_TIMEOUT",
        message: "Refused: atuin search timed out.",
      };
    case "signal":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_SIGNAL",
        message:
          failure.signal !== null
            ? `Refused: atuin search ended on signal ${failure.signal}.`
            : "Refused: atuin search ended on a signal.",
      };
    case "unconfirmed":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_UNCONFIRMED",
        message: "Refused: atuin process termination could not be confirmed.",
      };
    case "output-truncated":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_OUTPUT_TRUNCATED",
        message: "Refused: atuin output exceeded the 1 MiB limit.",
      };
    case "search-failed":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_SEARCH_FAILED",
        message: `Refused: atuin search exited with code ${String(failure.exitCode)}.`,
      };
    case "malformed-output":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_MALFORMED_OUTPUT",
        message: "Refused: atuin returned malformed ndjson output.",
      };
    default: {
      const unhandled: never = failure;
      return unhandled;
    }
  }
}

type RecentCommandDeps = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly execArgv: readonly string[];
  readonly deadlines: ReadHistoryDeadlines;
  readonly getBoundary: () => PathBoundary;
  readonly generateUuid: () => string;
};

function makeRecentCommand(deps: RecentCommandDeps) {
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
      options: [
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
      ],
    },
    capabilities: { programs: true },
    stations: [
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: SUCCESS_UNCHANGED,
        trigger: "Atuin returned recent history entries.",
        repairAction: null,
        guidance: { next: { kind: "done" } },
        independentObservable: "atuin-history.recent:ok",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: "DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED",
        trigger: "The Bun process started without --no-env-file.",
        repairAction: "Run the CLI with bun --no-env-file.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Re-run with bun --no-env-file so Bun does not load caller .env files.",
          },
        },
        independentObservable: "atuin-history.recent:no-env-file-required",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: "DOMAIN_ATUIN_HISTORY_ATUIN_NOT_FOUND",
        trigger: "Atuin was not found on PATH.",
        repairAction: "Install Atuin 18.26.0 or newer and put it on PATH.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Install Atuin 18.26.0 or newer and ensure it is on PATH.",
          },
        },
        independentObservable: "atuin-history.recent:atuin-not-found",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: "DOMAIN_ATUIN_HISTORY_ENV_NOT_FOUND",
        trigger: "The system env executable was not found.",
        repairAction: "Ensure the system env utility is available on PATH.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Ensure the system env utility is available on PATH.",
          },
        },
        independentObservable: "atuin-history.recent:env-not-found",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: "DOMAIN_ATUIN_HISTORY_TIMEOUT",
        trigger: "Atuin did not finish before the deadline.",
        repairAction: "Narrow the query or check the local Atuin database.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Retry with a smaller --limit or narrower date range.",
          },
        },
        independentObservable: "atuin-history.recent:timeout",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: "DOMAIN_ATUIN_HISTORY_SIGNAL",
        trigger: "Atuin terminated on a signal.",
        repairAction: "Retry the command and inspect the Atuin installation.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Retry the read; if it persists, inspect the local Atuin binary.",
          },
        },
        independentObservable: "atuin-history.recent:signal",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: "DOMAIN_ATUIN_HISTORY_UNCONFIRMED",
        trigger: "Atuin process shutdown could not be confirmed.",
        repairAction:
          "Retry the command after checking running Atuin processes.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Check for stuck Atuin processes and retry the read.",
          },
        },
        independentObservable: "atuin-history.recent:unconfirmed",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: "DOMAIN_ATUIN_HISTORY_OUTPUT_TRUNCATED",
        trigger: "Atuin output exceeded the 1 MiB capture limit.",
        repairAction: "Reduce --limit or narrow the date range.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Re-run with a smaller --limit or narrower date filters.",
          },
        },
        independentObservable: "atuin-history.recent:output-truncated",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: "DOMAIN_ATUIN_HISTORY_SEARCH_FAILED",
        trigger: "Atuin search exited with a non-zero status.",
        repairAction:
          "Check the Atuin version and local database configuration.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Verify Atuin 18.26.0 or newer is installed and readable.",
          },
        },
        independentObservable: "atuin-history.recent:search-failed",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.recent",
        causeCode: "DOMAIN_ATUIN_HISTORY_MALFORMED_OUTPUT",
        trigger: "Atuin returned output that did not parse as ndjson entries.",
        repairAction:
          "Verify Atuin supports --style ndjson (18.26.0 or newer).",
        guidance: {
          next: {
            kind: "instruction",
            text: "Verify Atuin 18.26.0 or newer is installed on PATH.",
          },
        },
        independentObservable: "atuin-history.recent:malformed-output",
      }),
    ],
    run: async (input, context) => {
      const outcome = await readHistory(
        {
          limit: input["--limit"] ?? DEFAULT_LIMIT,
          after: input["--after"],
          before: input["--before"],
          shell: input["--shell"],
        },
        {
          programs: context.programs,
          boundary: deps.getBoundary(),
          env: deps.env,
          cwd: deps.cwd,
          execArgv: deps.execArgv,
          deadlines: deps.deadlines,
          generateUuid: deps.generateUuid,
        },
      );

      if (!outcome.ok) {
        const refusal = refusalForFailure(outcome);
        return context.result(
          {
            commandIdentity: "atuin-history.recent",
            causeCode: refusal.causeCode,
          },
          {
            message: refusal.message,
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
          message: `${String(outcome.entries.length)} history entries.`,
          data: {
            schemaVersion: SCHEMA_VERSION,
            entries: outcome.entries.map((entry) => ({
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
            })),
          },
          effects: readOnlyEffects,
        },
      );
    },
  });
}

export function createRecentCommand(
  deps: RecentCommandDeps,
): ReturnType<typeof makeRecentCommand> {
  return makeRecentCommand(deps);
}
