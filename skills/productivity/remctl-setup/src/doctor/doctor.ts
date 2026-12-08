import { command, station } from "agent-cli-kernel";
import type { ParsedPath } from "agent-cli-kernel";
import {
  readOnlyEffects,
  readOnlyStationDefaults,
  remctlSetupCauses,
  SUCCESS_UNCHANGED,
} from "../causes.ts";
import type { DoctorDeadlines } from "./run.ts";
import { runDoctor } from "./run.ts";

type DoctorCommandDeps = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly execArgv: readonly string[];
  readonly latestReleaseUrl: string;
  readonly deadlines: DoctorDeadlines;
  readonly getEnvProgram: () => ParsedPath;
};

function buildDoctorCommand(deps: DoctorCommandDeps) {
  return command({
    identity: "remctl-setup.doctor",
    route: ["doctor"],
    summary:
      "Check whether RemCTL is installed, verified, and ready for agents.",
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
      station(remctlSetupCauses, {
        ...readOnlyStationDefaults,
        commandIdentity: "remctl-setup.doctor",
        causeCode: SUCCESS_UNCHANGED,
        trigger: "Doctor ran and emitted findings.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable: "remctl-setup.doctor:ran",
      }),
      station(remctlSetupCauses, {
        ...readOnlyStationDefaults,
        commandIdentity: "remctl-setup.doctor",
        causeCode: "DOMAIN_REMCTL_SETUP_NO_ENV_FILE_REQUIRED",
        trigger: "Bun was invoked without --no-env-file.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Run bun --no-env-file <skill-dir>/dist/cli.mjs doctor.",
          },
        },
        repairAction: "Run bun --no-env-file <skill-dir>/dist/cli.mjs doctor.",
        independentObservable: "remctl-setup.doctor:no-env-file-required",
      }),
    ],
    run: async (_input, context) => {
      if (!deps.execArgv.includes("--no-env-file")) {
        return context.result(
          {
            commandIdentity: "remctl-setup.doctor",
            causeCode: "DOMAIN_REMCTL_SETUP_NO_ENV_FILE_REQUIRED",
          },
          {
            message:
              "Refused (no-env-file-required): run bun --no-env-file <skill-dir>/dist/cli.mjs doctor.",
            data: {
              cause: "no-env-file-required",
              repair: "run `bun --no-env-file <skill-dir>/dist/cli.mjs doctor`",
            },
            effects: readOnlyEffects,
          },
        );
      }

      const report = await runDoctor({
        env: deps.env,
        latestReleaseUrl: deps.latestReleaseUrl,
        deadlines: deps.deadlines,
        programs: context.programs,
        envProgram: deps.getEnvProgram(),
        signal: context.signal,
      });
      return context.result(
        {
          commandIdentity: "remctl-setup.doctor",
          causeCode: SUCCESS_UNCHANGED,
        },
        {
          message: `RemCTL doctor status: ${report.worst}.`,
          data: {
            worst: report.worst,
            checks: report.checks,
          },
          effects: readOnlyEffects,
        },
      );
    },
  });
}

type DoctorCommand = ReturnType<typeof buildDoctorCommand>;

export function createDoctorCommand(deps: DoctorCommandDeps): DoctorCommand {
  return buildDoctorCommand(deps);
}
