import { contractFor } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { atuinHistoryCauses } from "./causes.ts";
import type { PathBoundary, ReadHistoryDeadlines } from "./history/read.ts";
import { createRecentCommand } from "./history/recent.ts";

export type AtuinHistoryDeadlines = ReadHistoryDeadlines & {
  readonly lookupMilliseconds: number;
};

export type AtuinHistoryCliOptions = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly execArgv: readonly string[];
  readonly now: () => Date;
  readonly pinFile: string;
  readonly latestReleaseUrl: string;
  readonly deadlines: AtuinHistoryDeadlines;
  readonly generateUuid?: () => string;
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
    cwd: options.cwd,
    execArgv: options.execArgv,
    deadlines: options.deadlines,
    getBoundary,
    generateUuid: options.generateUuid ?? (() => crypto.randomUUID()),
  });

  const contract = contractFor({
    cli: "atuin-history",
    version: "0.1.0",
    commands: [recent],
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
