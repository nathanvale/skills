import { contractFor } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { atuinHistoryCauses } from "./causes.ts";
import { createDoctorCommand } from "./doctor/doctor.ts";
import type { PathBoundary, ReadHistoryDeadlines } from "./history/read.ts";
import { createRecentCommand } from "./history/recent.ts";

export type AtuinHistoryDeadlines = ReadHistoryDeadlines & {
  readonly lookup: number;
};

export type AtuinHistoryCliOptions = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly execArgv: readonly string[];
  readonly now: () => Date;
  readonly pinFile: string;
  readonly latestReleaseUrl: string;
  readonly deadlines: AtuinHistoryDeadlines;
};

export type AtuinHistoryRuntime = {
  readonly contract: ReturnType<typeof contractFor>;
  readonly setup: {
    readonly addons: {
      readonly programs: ReturnType<typeof programsAddon>;
    };
  };
};

export function createAtuinHistoryCli(
  options: AtuinHistoryCliOptions,
): AtuinHistoryRuntime {
  let contractBoundary: PathBoundary | null = null;
  const getBoundary = (): PathBoundary => {
    if (contractBoundary === null) {
      throw new Error("Contract boundary accessed before initialization.");
    }
    return contractBoundary;
  };

  const recent = createRecentCommand({
    env: options.env,
    execArgv: options.execArgv,
    deadlines: options.deadlines,
    getBoundary,
  });

  const doctor = createDoctorCommand({
    env: options.env,
    cwd: options.cwd,
    execArgv: options.execArgv,
    pinFile: options.pinFile,
    latestReleaseUrl: options.latestReleaseUrl,
    deadlines: options.deadlines,
    getBoundary,
  });

  const contract = contractFor({
    cli: "atuin-history",
    version: "0.1.0",
    commands: [recent, doctor],
    causes: atuinHistoryCauses,
    installedAddons: ["programs"],
  });
  contractBoundary = contract.boundary;

  return {
    contract,
    setup: {
      addons: { programs: programsAddon() },
    },
  };
}
