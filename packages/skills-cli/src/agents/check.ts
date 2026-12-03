import type { commonCauses } from "agent-cli-kernel";
import { command, station } from "agent-cli-kernel";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import { agentsPlan, brokenFacts, brokenRepair } from "./package-facts.ts";

const succeeded = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const identity = "skills.agents.check";
const syncRepair =
  "run bun run agents:sync, then commit the AGENTS.md files it rewrote.";

export const agentsCheckCommand = command({
  identity,
  route: ["agents", "check"],
  summary:
    "Check that every workspace package AGENTS.md holds a current package-facts block.",
  input: {
    arguments: [],
    options: [rootOption],
    constraints: [],
    deadlineSupported: false,
    additionalArguments: false,
    additionalOptions: false,
  },
  capabilities: {},
  stations: [
    station(repositoryCauses, {
      ...readOnlyStation,
      commandIdentity: identity,
      causeCode: succeeded,
      trigger:
        "Every package AGENTS.md holds the block package.json and turbo.json give.",
      guidance: { next: { kind: "done" } },
      repairAction: null,
      independentObservable: "Each rendered block equals the one on disk.",
    }),
    station(repositoryCauses, {
      ...readOnlyStation,
      commandIdentity: identity,
      causeCode: "DOMAIN_AGENTS_BLOCK_STALE",
      trigger: "A package AGENTS.md has no block, or a block that differs.",
      guidance: {
        next: { kind: "command", command: "skills.agents.sync", args: [] },
      },
      repairAction: `Repair: ${syncRepair}`,
      independentObservable: "A rendered block differs from the file.",
    }),
    station(repositoryCauses, {
      ...readOnlyStation,
      commandIdentity: identity,
      causeCode: "DOMAIN_AGENTS_BLOCK_BROKEN",
      trigger:
        "A package AGENTS.md has unmatched, repeated or reversed markers.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Repair the markers by hand, then run agents sync.",
        },
      },
      repairAction: `Repair: ${brokenRepair}`,
      independentObservable: "The marker lines do not pair up.",
    }),
  ],
  run: (input, context) => {
    const plan = agentsPlan(input["--root"]);
    if (plan.kind === "planned" && plan.stale.length === 0)
      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: `${String(plan.files.length)} package AGENTS.md file${plan.files.length === 1 ? "" : "s"} hold a current package-facts block.`,
          data: {
            root: plan.root,
            checked: plan.files.map((file) => file.path),
          },
          effects: noEffects,
        },
      );
    if (plan.kind === "planned")
      return context.result(
        { commandIdentity: identity, causeCode: "DOMAIN_AGENTS_BLOCK_STALE" },
        {
          message: `Stale or missing package-facts block: ${plan.stale.map((file) => `${file.path} (${file.hadBlock ? "stale" : "missing"})`).join(", ")}. Repair: ${syncRepair}`,
          data: null,
          effects: noEffects,
        },
      );
    return context.result(
      { commandIdentity: identity, causeCode: "DOMAIN_AGENTS_BLOCK_BROKEN" },
      brokenFacts(plan.words),
    );
  },
});
