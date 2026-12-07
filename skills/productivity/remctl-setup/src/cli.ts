import { contractFor } from "agent-cli-kernel";
import type { ParsedPath } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { remctlSetupCauses } from "./causes.ts";
import { createDoctorCommand } from "./doctor/doctor.ts";
import type { DoctorDeadlines } from "./doctor/run.ts";

export type RemctlSetupCliOptions = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly execArgv: readonly string[];
  readonly latestReleaseUrl: string;
  readonly deadlines: DoctorDeadlines;
};

export const DEFAULT_LATEST_RELEASE_URL =
  "https://api.github.com/repos/viticci/remctl/releases/latest";

export const DEFAULT_DEADLINES: DoctorDeadlines = {
  version: 5_000,
  doctor: 60_000,
  lookup: 5_000,
  shutdown: 1_000,
};

export type RemctlSetupRuntime = {
  readonly contract: ReturnType<typeof contractFor>;
  readonly setup: {
    readonly addons: {
      readonly programs: ReturnType<typeof programsAddon>;
    };
  };
};

const envExecutablePath = ["", "usr", "bin", "env"].join("/");

export function createRemctlSetupCli(
  options: RemctlSetupCliOptions,
): RemctlSetupRuntime {
  let envProgram: ParsedPath | null = null;
  const getEnvProgram = (): ParsedPath => {
    if (envProgram === null) {
      throw new Error("Contract boundary accessed before initialization.");
    }
    return envProgram;
  };

  const doctor = createDoctorCommand({
    env: options.env,
    execArgv: options.execArgv,
    latestReleaseUrl: options.latestReleaseUrl,
    deadlines: options.deadlines,
    getEnvProgram,
  });

  const contract = contractFor({
    cli: "remctl-setup",
    commands: [doctor],
    causes: remctlSetupCauses,
    installedAddons: ["programs"],
  });
  envProgram = contract.boundary.path(envExecutablePath);

  return {
    contract,
    setup: {
      addons: { programs: programsAddon() },
    },
  };
}
