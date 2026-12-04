import type { commonCauses } from "agent-cli-kernel";
import { command, station } from "agent-cli-kernel";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import {
  blocksPlan,
  brokenRepair,
  driftWords,
  sourcesFolder,
  sourcesRepair,
  syncRepair,
} from "./copies.ts";

const succeeded = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const identity = "skills.blocks.check";

export const blocksBrokenStation = <Identity extends string>(
  commandIdentity: Identity,
) =>
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity,
    causeCode: "DOMAIN_BLOCKS_BROKEN",
    trigger:
      "A copy is not a regular file, or has missing, repeated or reversed Block markers.",
    guidance: {
      next: {
        kind: "instruction",
        text: "Repair the Block markers by hand, then run blocks sync.",
      },
    },
    repairAction: `Repair: ${brokenRepair}`,
    independentObservable: "The Block marker lines do not pair up.",
  });

export const blocksSourcesStation = <Identity extends string>(
  commandIdentity: Identity,
) =>
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity,
    causeCode: "DOMAIN_BLOCKS_SOURCES_INVALID",
    trigger: `${sourcesFolder}/copies.json is unreadable, or a block lacks its source or a source lacks its entry.`,
    guidance: {
      next: {
        kind: "instruction",
        text: `Repair ${sourcesFolder} by hand, then run blocks check.`,
      },
    },
    repairAction: `Repair: ${sourcesRepair}`,
    independentObservable: "copies.json and the source files disagree.",
  });

export const blocksCheckCommand = command({
  identity,
  route: ["blocks", "check"],
  summary: `Check that every copy of shared skill text holds its source from ${sourcesFolder} between its Block markers.`,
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
      trigger: "Every copy holds the block its source gives.",
      guidance: { next: { kind: "done" } },
      repairAction: null,
      independentObservable: "Each rendered block equals the one on disk.",
    }),
    station(repositoryCauses, {
      ...readOnlyStation,
      commandIdentity: identity,
      causeCode: "DOMAIN_BLOCKS_DRIFT",
      trigger: "A copy holds a block that differs from its source.",
      guidance: {
        next: {
          kind: "command",
          command: "skills.blocks.sync",
          args: ["--root", "{binding.root}"],
        },
      },
      repairAction: `Repair: ${syncRepair}`,
      independentObservable: "A rendered block differs from the file.",
    }),
    blocksBrokenStation(identity),
    blocksSourcesStation(identity),
  ],
  run: (input, context) => {
    const plan = blocksPlan(input["--root"]);
    if (plan.kind === "refused")
      return context.result(
        { commandIdentity: identity, causeCode: plan.causeCode },
        plan.facts,
      );
    if (plan.stale.length > 0)
      return context.result(
        { commandIdentity: identity, causeCode: "DOMAIN_BLOCKS_DRIFT" },
        {
          message: `Marked block drift: ${driftWords(plan.stale)}. Repair: ${syncRepair}`,
          data: null,
          effects: noEffects,
          bindings: { root: plan.root },
        },
      );
    return context.result(
      { commandIdentity: identity, causeCode: succeeded },
      {
        message: `${String(plan.files.length)} cop${plan.files.length === 1 ? "y holds" : "ies hold"} current Marked blocks.`,
        data: {
          root: plan.root,
          checked: plan.files.map((file) => file.path),
          blocks: plan.blocks,
        },
        effects: noEffects,
      },
    );
  },
});
