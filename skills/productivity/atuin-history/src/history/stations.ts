import { station } from "agent-cli-kernel";
import {
  SUCCESS_UNCHANGED,
  atuinHistoryCauses,
  requiredStationFields,
} from "../causes.ts";
import type { ReadHistoryOutcome } from "./read.ts";

type FailureOutcome = Extract<ReadHistoryOutcome, { readonly ok: false }>;

type HistoryCommandIdentity = "atuin-history.recent" | "atuin-history.search";

export function refusalForFailure(failure: FailureOutcome): {
  readonly causeCode:
    | "DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED"
    | "DOMAIN_ATUIN_HISTORY_SESSION_REQUIRED"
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
    case "session-required":
      return {
        causeCode: "DOMAIN_ATUIN_HISTORY_SESSION_REQUIRED",
        message:
          "Refused: --scope session requires ATUIN_SESSION to be set in the environment.",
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

function makeHistoryStations<Identity extends HistoryCommandIdentity>(
  commandIdentity: Identity,
  successTrigger: string,
) {
  return [
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: SUCCESS_UNCHANGED,
      trigger: successTrigger,
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: `${commandIdentity}:ok`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED",
      trigger: "The Bun process started without --no-env-file.",
      repairAction: "Run the CLI with bun --no-env-file.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Re-run with bun --no-env-file so Bun does not load caller .env files.",
        },
      },
      independentObservable: `${commandIdentity}:no-env-file-required`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_SESSION_REQUIRED",
      trigger: "Session scope was requested without ATUIN_SESSION.",
      repairAction:
        "Run from an Atuin-initialized shell or choose another scope.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Omit session scope or run from a shell where ATUIN_SESSION is set.",
        },
      },
      independentObservable: `${commandIdentity}:session-required`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_ATUIN_NOT_FOUND",
      trigger: "Atuin was not found on PATH.",
      repairAction: "Install Atuin 18.26.0 or newer and put it on PATH.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Install Atuin 18.26.0 or newer and ensure it is on PATH.",
        },
      },
      independentObservable: `${commandIdentity}:atuin-not-found`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_ENV_NOT_FOUND",
      trigger: "The system env executable was not found.",
      repairAction: "Ensure the system env utility is available on PATH.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Ensure the system env utility is available on PATH.",
        },
      },
      independentObservable: `${commandIdentity}:env-not-found`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_TIMEOUT",
      trigger: "Atuin did not finish before the deadline.",
      repairAction: "Narrow the query or check the local Atuin database.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Retry with a smaller --limit or narrower date range.",
        },
      },
      independentObservable: `${commandIdentity}:timeout`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_SIGNAL",
      trigger: "Atuin terminated on a signal.",
      repairAction: "Retry the command and inspect the Atuin installation.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Retry the read; if it persists, inspect the local Atuin binary.",
        },
      },
      independentObservable: `${commandIdentity}:signal`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_UNCONFIRMED",
      trigger: "Atuin process shutdown could not be confirmed.",
      repairAction: "Retry the command after checking running Atuin processes.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Check for stuck Atuin processes and retry the read.",
        },
      },
      independentObservable: `${commandIdentity}:unconfirmed`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_OUTPUT_TRUNCATED",
      trigger: "Atuin output exceeded the 1 MiB capture limit.",
      repairAction: "Reduce --limit or narrow the date range.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Re-run with a smaller --limit or narrower date filters.",
        },
      },
      independentObservable: `${commandIdentity}:output-truncated`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_SEARCH_FAILED",
      trigger: "Atuin search exited with a non-zero status.",
      repairAction: "Check the Atuin version and local database configuration.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Verify Atuin 18.26.0 or newer is installed and readable.",
        },
      },
      independentObservable: `${commandIdentity}:search-failed`,
    }),
    station(atuinHistoryCauses, {
      ...requiredStationFields,
      commandIdentity,
      causeCode: "DOMAIN_ATUIN_HISTORY_MALFORMED_OUTPUT",
      trigger: "Atuin returned output that did not parse as ndjson entries.",
      repairAction: "Verify Atuin supports --style ndjson (18.26.0 or newer).",
      guidance: {
        next: {
          kind: "instruction",
          text: "Verify Atuin 18.26.0 or newer is installed on PATH.",
        },
      },
      independentObservable: `${commandIdentity}:malformed-output`,
    }),
  ] as const;
}

export function buildRecentStations(): ReturnType<
  typeof makeHistoryStations<"atuin-history.recent">
> {
  return makeHistoryStations(
    "atuin-history.recent",
    "Atuin returned recent history entries.",
  );
}

export function buildSearchStations(): ReturnType<
  typeof makeHistoryStations<"atuin-history.search">
> {
  return makeHistoryStations(
    "atuin-history.search",
    "Atuin returned matching history entries.",
  );
}
