import { contractFor } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { productNamingCauses } from "./causes.ts";
import type { Milliseconds } from "./screen/brands.ts";
import { createScreenCommand } from "./screen/commands.ts";
import { createDoctorCommand } from "./screen/doctor.ts";
import type { PathBoundary, ScreenPorts } from "./screen/ports.ts";
import { createVariantsCommand } from "./screen/variants.ts";

export type ProductNamingCliOptions = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly ports: ScreenPorts;
  readonly repoSearchDelayMs: Milliseconds;
};

export type ProductNamingRuntime = {
  readonly contract: ReturnType<typeof contractFor>;
  readonly setup: {
    readonly addons: {
      readonly programs: ReturnType<typeof programsAddon>;
    };
  };
};

export function createProductNamingCli(
  options: ProductNamingCliOptions,
): ProductNamingRuntime {
  let contractBoundary: PathBoundary | null = null;
  const getBoundary = (): PathBoundary => {
    if (contractBoundary === null) {
      throw new Error("Contract boundary accessed before initialization.");
    }
    return contractBoundary;
  };

  const screen = createScreenCommand({
    env: options.env,
    ports: options.ports,
    repoSearchDelayMs: options.repoSearchDelayMs,
    getBoundary,
  });
  const variants = createVariantsCommand();
  const doctor = createDoctorCommand({
    env: options.env,
    ports: options.ports,
    getBoundary,
  });

  const contract = contractFor({
    cli: "product-naming",
    version: "0.2.0",
    commands: [screen, variants, doctor],
    causes: productNamingCauses,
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
