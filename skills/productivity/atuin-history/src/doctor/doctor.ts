import { command, station } from "agent-cli-kernel";
import {
  SUCCESS_UNCHANGED,
  atuinHistoryCauses,
  readOnlyEffects,
  requiredStationFields,
} from "../causes.ts";
import type { PathBoundary } from "../history/read.ts";
import type { DoctorFinding } from "./finding.ts";
import type { DoctorDeadlines } from "./run.ts";
import { runDoctor } from "./run.ts";

type DoctorCommandDeps = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly execArgv: readonly string[];
  readonly now: () => Date;
  readonly pinFile: string;
  readonly latestReleaseUrl: string;
  readonly deadlines: DoctorDeadlines;
  readonly getBoundary: () => PathBoundary;
};

type SerializedDoctorFinding =
  | {
      readonly check: string;
      readonly status: "ok" | "skipped";
      readonly cause: string;
      readonly route?: string;
    }
  | {
      readonly check: string;
      readonly status: "warn" | "fail";
      readonly cause: string;
      readonly repair: string;
      readonly route?: string;
    };

function serializeFinding(finding: DoctorFinding): SerializedDoctorFinding {
  switch (finding.status) {
    case "ok":
    case "skipped":
      return finding.route !== undefined
        ? {
            check: finding.check,
            status: finding.status,
            cause: finding.cause,
            route: finding.route,
          }
        : {
            check: finding.check,
            status: finding.status,
            cause: finding.cause,
          };
    case "warn":
    case "fail":
      return finding.route !== undefined
        ? {
            check: finding.check,
            status: finding.status,
            cause: finding.cause,
            repair: finding.repair,
            route: finding.route,
          }
        : {
            check: finding.check,
            status: finding.status,
            cause: finding.cause,
            repair: finding.repair,
          };
    default: {
      const unhandled: never = finding;
      return unhandled;
    }
  }
}

function makeDoctorCommand(deps: DoctorCommandDeps) {
  return command({
    identity: "atuin-history.doctor",
    route: ["doctor"],
    summary:
      "Check Atuin installation, pin, latest release, shell hook, filters, database, and agent read.",
    input: {
      arguments: [],
      options: [],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: { programs: true },
    stations: [
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.doctor",
        causeCode: SUCCESS_UNCHANGED,
        trigger: "Doctor completed its checks.",
        repairAction: null,
        guidance: { next: { kind: "done" } },
        independentObservable: "atuin-history.doctor:ok",
      }),
      station(atuinHistoryCauses, {
        ...requiredStationFields,
        commandIdentity: "atuin-history.doctor",
        causeCode: "DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED",
        trigger: "The Bun process started without --no-env-file.",
        repairAction: "Run the CLI with bun --no-env-file.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Re-run with bun --no-env-file so Bun does not load caller .env files.",
          },
        },
        independentObservable: "atuin-history.doctor:no-env-file-required",
      }),
    ],
    run: async (_input, context) => {
      const outcome = await runDoctor({
        programs: context.programs,
        boundary: deps.getBoundary(),
        signal: context.signal,
        env: deps.env,
        cwd: deps.cwd,
        execArgv: deps.execArgv,
        now: deps.now,
        pinFile: deps.pinFile,
        latestReleaseUrl: deps.latestReleaseUrl,
        deadlines: deps.deadlines,
      });

      if (!outcome.ok) {
        return context.result(
          {
            commandIdentity: "atuin-history.doctor",
            causeCode: "DOMAIN_ATUIN_HISTORY_NO_ENV_FILE_REQUIRED",
          },
          {
            message: "Refused: invoke Bun with --no-env-file.",
            data: null,
            effects: readOnlyEffects,
          },
        );
      }

      return context.result(
        {
          commandIdentity: "atuin-history.doctor",
          causeCode: SUCCESS_UNCHANGED,
        },
        {
          message: `Doctor finished with worst status: ${outcome.worst}.`,
          data: {
            worst: outcome.worst,
            checks: outcome.checks.map((finding) => serializeFinding(finding)),
          },
          effects: readOnlyEffects,
        },
      );
    },
  });
}

export function createDoctorCommand(
  deps: DoctorCommandDeps,
): ReturnType<typeof makeDoctorCommand> {
  return makeDoctorCommand(deps);
}
