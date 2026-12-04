import { constants, lstatSync } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { commonCauses } from "agent-cli-kernel";
import { changing, station } from "agent-cli-kernel";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import type { SkillsState } from "../shared/state.ts";
import { pendingStep, realPathOf } from "../shared/state.ts";
import { blocksBrokenStation, blocksSourcesStation } from "./check.ts";
import type { BlockCopy } from "./copies.ts";
import { blocksPlan, resolveInsideRoot, sourcesFolder } from "./copies.ts";

const completed = "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses;
const identity = "skills.blocks.sync";
const unresolvedRepair =
  "Repair: run bun run start -- pending to see the copies and operation id, then check those files by hand. They stay blocked until a qualified close exists.";
const heldRepair =
  "Repair: run bun run start -- pending to see the other blocks sync, wait for it to end, then run bun run blocks:sync again.";
const unavailableRepair =
  "Repair: check the state folder (SKILLS_STATE_HOME) is a writable folder, then run blocks sync again.";

function handoff(reason: string) {
  return {
    handoff: { owner: "human", reason, inspect: [pendingStep] },
  } as const;
}

const syncStations = [
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: completed,
    trigger:
      "Every copy reads back with its source between its Block markers; drifted copies were rewritten first.",
    guidance: {
      next: {
        kind: "instruction",
        text: "Commit the copies the data lists.",
      },
    },
    repairAction: null,
    independentObservable: "Each rewritten copy reads back as rendered.",
  }),
  blocksBrokenStation(identity),
  blocksSourcesStation(identity),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_BLOCKS_UNCONFIRMED",
    trigger: "A rewritten copy did not read back as rendered.",
    guidance: handoff("The Marked block rewrite is not confirmed."),
    repairAction: unresolvedRepair,
    independentObservable: "The blocks.copies read-back returned false.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_BLOCKS_HELD",
    trigger: "Another blocks sync is rewriting the same copies.",
    guidance: handoff("Another blocks sync is running."),
    repairAction: heldRepair,
    independentObservable: "The state add-on refused with held-lock.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_BLOCKS_UNRESOLVED",
    trigger: "An earlier blocks sync of the same copies never finished.",
    guidance: handoff("An earlier blocks sync never finished."),
    repairAction: unresolvedRepair,
    independentObservable: "The state add-on refused with unresolved-case.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_BLOCKS_UNAVAILABLE",
    trigger: "The state folder cannot take a change.",
    guidance: handoff("The state folder cannot take a change."),
    repairAction: unavailableRepair,
    independentObservable: "The state add-on refused the transaction.",
  }),
] as const;

function refusal(kind: string) {
  if (kind === "held-lock")
    return { causeCode: "DOMAIN_BLOCKS_HELD", repair: heldRepair } as const;
  if (kind === "unresolved-case")
    return {
      causeCode: "DOMAIN_BLOCKS_UNRESOLVED",
      repair: unresolvedRepair,
    } as const;
  return {
    causeCode: "DOMAIN_BLOCKS_UNAVAILABLE",
    repair: unavailableRepair,
  } as const;
}

const readWriteNoFollow = constants.O_RDWR | constants.O_NOFOLLOW;

async function rewriteOne(root: string, file: BlockCopy): Promise<void> {
  const realFile = resolveInsideRoot(root, file.path);
  if (realFile === undefined)
    throw new Error(`${file.path} is no longer a regular file inside ${root}.`);
  const handle = await open(realFile, readWriteNoFollow);
  try {
    const opened = await handle.stat();
    if (!opened.isFile())
      throw new Error(`${file.path} is not a regular file.`);
    const rechecked = resolveInsideRoot(root, file.path);
    if (rechecked !== realFile)
      throw new Error(`${file.path} changed path before write.`);
    const currentEntry = lstatSync(realFile);
    if (currentEntry.dev !== opened.dev || currentEntry.ino !== opened.ino)
      throw new Error(`${file.path} was replaced before write.`);
    const onDisk = await handle.readFile({ encoding: "utf8" });
    if (onDisk !== file.current)
      throw new Error(`${file.path} changed after planning.`);
    const bytes = Buffer.from(file.wanted, "utf8");
    await handle.truncate(0);
    let written = 0;
    while (written < bytes.byteLength) {
      const step = await handle.write(
        bytes,
        written,
        bytes.byteLength - written,
        written,
      );
      written += step.bytesWritten;
    }
  } finally {
    await handle.close();
  }
}

async function rewrite(root: string, stale: readonly BlockCopy[]) {
  for (const file of stale) await rewriteOne(root, file);
}

async function confirmed(root: string, files: readonly BlockCopy[]) {
  for (const file of files) {
    const realFile = resolveInsideRoot(root, file.path);
    if (realFile === undefined) return false;
    if ((await readFile(realFile, "utf8")) !== file.wanted) return false;
  }
  return true;
}

export function blocksSyncCommand(state: SkillsState) {
  return changing({
    identity,
    route: ["blocks", "sync"],
    summary: `Rewrite every copy of shared skill text between its Block markers from its source in ${sourcesFolder}; never creates a file.`,
    input: {
      arguments: [],
      options: [rootOption],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
    effectClass: "repository-local",
    effects: ["blocks.copies"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_BLOCKS_HELD",
    unresolvedCaseCause: "DOMAIN_BLOCKS_UNRESOLVED",
    stations: syncStations,
    run: async (input, context) => {
      const plan = blocksPlan(input["--root"]);
      if (plan.kind === "refused")
        return context.result(
          { commandIdentity: identity, causeCode: plan.causeCode },
          plan.facts,
        );
      const { root, files, stale } = plan;
      const rewritten = stale.map((file) => file.path);
      const outcome = await state.transaction(
        context.state,
        {
          command: identity,
          scope: {
            resources:
              files.length === 0
                ? [{ resource: "blocks-root", key: realPathOf(root) }]
                : files.map((file) => ({
                    resource: "blocks-file",
                    key: realPathOf(join(root, file.path)),
                  })),
          },
          facts: { root, rewritten },
        },
        async (transaction) => {
          await transaction.record(
            "blocks.copies",
            () => rewrite(root, stale),
            () => confirmed(root, files),
          );
        },
      );
      if (outcome.kind !== "ran") {
        const refused = refusal(outcome.kind);
        return context.result(
          { commandIdentity: identity, causeCode: refused.causeCode },
          {
            message: `No copy was rewritten (${outcome.kind}). ${refused.repair}`,
            data: null,
            effects: noEffects,
          },
        );
      }
      if (outcome.proof.transactionState === "unchanged")
        return context.result(
          { commandIdentity: identity, causeCode: "DOMAIN_BLOCKS_UNAVAILABLE" },
          {
            message: `No copy was rewritten. ${unavailableRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      if (outcome.proof.transactionState !== "completed")
        return context.result(
          { commandIdentity: identity, causeCode: "DOMAIN_BLOCKS_UNCONFIRMED" },
          {
            message: `The rewrite of ${rewritten.join(", ")} did not read back. ${unresolvedRepair}`,
            data: null,
            transaction: outcome.proof,
          },
        );
      return context.result(
        { commandIdentity: identity, causeCode: completed },
        {
          message:
            rewritten.length === 0
              ? `${String(files.length)} cop${files.length === 1 ? "y" : "ies"} already current; nothing rewritten.`
              : `Rewrote the Marked blocks in ${rewritten.join(", ")}.`,
          data: { root, rewritten },
          transaction: outcome.proof,
        },
      );
    },
  });
}
