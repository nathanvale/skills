import { constants } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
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
import type { AgentsFile } from "./package-facts.ts";
import { agentsPlan, brokenFacts, brokenRepair } from "./package-facts.ts";
import { stagingConfirmed, stagingRequest } from "./staging.ts";
import type { PathParser } from "../shared/programs.ts";

const completed = "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses;
const identity = "skills.agents.sync";
const unresolvedRepair =
  "Repair: run bun run start -- pending to see the AGENTS.md files and operation id, then check those files by hand. They stay blocked until a qualified close exists.";
const gitRepair =
  "install git so it is on PATH, or run bun run agents:sync without --stage.";
const unavailableRepair =
  "Repair: check the state folder (SKILLS_STATE_HOME) is a writable folder, then run agents sync again.";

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
      "Every package AGENTS.md reads back with the current block; stale or missing blocks were rewritten first.",
    guidance: {
      next: {
        kind: "instruction",
        text: "Commit the AGENTS.md files the data lists.",
      },
    },
    repairAction: null,
    independentObservable: "Each rewritten file reads back as rendered.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_AGENTS_BLOCK_BROKEN",
    trigger: "A package AGENTS.md has unmatched, repeated or reversed markers.",
    guidance: {
      next: {
        kind: "instruction",
        text: "Repair the markers by hand, then run agents sync again.",
      },
    },
    repairAction: `Repair: ${brokenRepair}`,
    independentObservable: "The marker lines do not pair up.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PROGRAM_MISSING",
    trigger: "--stage was given and git is not on PATH.",
    guidance: {
      next: {
        kind: "instruction",
        text: "Install git, or run agents sync without --stage.",
      },
    },
    repairAction: `Repair: ${gitRepair}`,
    independentObservable: "Bun.which('git') returns null.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_AGENTS_UNCONFIRMED",
    trigger:
      "A rewritten AGENTS.md did not read back as rendered, or --stage could not confirm it in the index.",
    guidance: handoff("The AGENTS.md rewrite is not confirmed."),
    repairAction: unresolvedRepair,
    independentObservable: "The agents.package-facts read-back returned false.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_AGENTS_HELD",
    trigger: "Another agents sync is rewriting the same files.",
    guidance: handoff("Another agents sync is running."),
    repairAction:
      "Repair: run bun run start -- pending to see the other agents sync, wait for it to end, then run bun run agents:sync again.",
    independentObservable: "The state add-on refused with held-lock.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_AGENTS_UNRESOLVED",
    trigger: "An earlier agents sync of the same files never finished.",
    guidance: handoff("An earlier agents sync never finished."),
    repairAction: unresolvedRepair,
    independentObservable: "The state add-on refused with unresolved-case.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_AGENTS_UNAVAILABLE",
    trigger: "The state folder cannot take a change.",
    guidance: handoff("The state folder cannot take a change."),
    repairAction: unavailableRepair,
    independentObservable: "The state add-on refused the transaction.",
  }),
] as const;

function refusalCause(kind: string) {
  if (kind === "held-lock") return "DOMAIN_AGENTS_HELD" as const;
  if (kind === "unresolved-case") return "DOMAIN_AGENTS_UNRESOLVED" as const;
  return "DOMAIN_AGENTS_UNAVAILABLE" as const;
}

function refusalRepair(kind: string): string {
  if (kind === "held-lock")
    return "Repair: run bun run start -- pending to see the other agents sync, wait for it to end, then run bun run agents:sync again.";
  if (kind === "unresolved-case") return unresolvedRepair;
  return unavailableRepair;
}

const writeNoFollow =
  constants.O_WRONLY |
  constants.O_CREAT |
  constants.O_TRUNC |
  constants.O_NOFOLLOW;

async function rewrite(root: string, stale: readonly AgentsFile[]) {
  for (const file of stale)
    await writeFile(join(root, file.path), file.wanted, {
      flag: writeNoFollow,
    });
}

async function confirmed(root: string, stale: readonly AgentsFile[]) {
  for (const file of stale)
    if ((await readFile(join(root, file.path), "utf8")) !== file.wanted)
      return false;
  return true;
}

export function agentsSyncCommand(state: SkillsState, parsePath: PathParser) {
  return changing({
    identity,
    route: ["agents", "sync"],
    summary:
      "Rewrite the package-facts block in every workspace package AGENTS.md from package.json and turbo.json; never creates a file.",
    input: {
      arguments: [],
      options: [
        {
          name: "--stage",
          aliases: [],
          summary:
            "Also stage exactly the AGENTS.md files this run rewrote (git add), as the pre-commit hook does.",
          required: false,
          repeatable: false,
          value: null,
        },
        rootOption,
      ],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: { programs: true },
    effectClass: "repository-local",
    effects: ["agents.package-facts", "agents.staged"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_AGENTS_HELD",
    unresolvedCaseCause: "DOMAIN_AGENTS_UNRESOLVED",
    stations: syncStations,
    run: async (input, context) => {
      const plan = agentsPlan(input["--root"]);
      if (plan.kind === "broken")
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_AGENTS_BLOCK_BROKEN",
          },
          brokenFacts(plan.words),
        );
      const { root, files, stale } = plan;
      const rewritten = stale.map((file) => file.path);
      const stage = input["--stage"] === true;
      const found = stage ? Bun.which("git") : null;
      if (stage && found === null)
        return context.result(
          { commandIdentity: identity, causeCode: "DOMAIN_PROGRAM_MISSING" },
          {
            message: `git is not on PATH, so --stage cannot stage the rewritten files. Repair: ${gitRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      const git = found === null ? null : parsePath(found);
      const staged = git === null ? [] : rewritten;
      const outcome = await state.transaction(
        context.state,
        {
          command: identity,
          scope: {
            resources:
              files.length === 0
                ? [{ resource: "agents-root", key: realPathOf(root) }]
                : files.map((file) => ({
                    resource: "agents-file",
                    key: realPathOf(join(root, file.path)),
                  })),
          },
          facts: { root, rewritten },
        },
        async (transaction) => {
          let factsConfirmed = false;
          await transaction.record(
            "agents.package-facts",
            () => rewrite(root, stale),
            async () => {
              factsConfirmed = await confirmed(root, files);
              return factsConfirmed;
            },
          );
          if (!factsConfirmed) return;
          await transaction.record(
            "agents.staged",
            (recorded) =>
              git === null || staged.length === 0
                ? Promise.resolve(null)
                : context.programs
                    .domain(recorded)
                    .start(stagingRequest(git, root, staged)),
            (added) =>
              git === null || added === null
                ? Promise.resolve(true)
                : stagingConfirmed(context.programs, git, root, staged, added),
          );
        },
      );
      if (outcome.kind !== "ran")
        return context.result(
          { commandIdentity: identity, causeCode: refusalCause(outcome.kind) },
          {
            message: `Nothing was rewritten: ${outcome.kind}. ${refusalRepair(outcome.kind)}`,
            data: null,
            effects: noEffects,
          },
        );
      if (outcome.proof.transactionState === "unchanged")
        return context.result(
          { commandIdentity: identity, causeCode: "DOMAIN_AGENTS_UNAVAILABLE" },
          {
            message: `Nothing was rewritten. ${unavailableRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      if (outcome.proof.transactionState !== "completed")
        return context.result(
          { commandIdentity: identity, causeCode: "DOMAIN_AGENTS_UNCONFIRMED" },
          {
            message: `The rewrite or staging of ${rewritten.join(", ")} did not read back. ${unresolvedRepair}`,
            data: null,
            transaction: outcome.proof,
          },
        );
      return context.result(
        { commandIdentity: identity, causeCode: completed },
        {
          message:
            rewritten.length === 0
              ? `${String(files.length)} package AGENTS.md file${files.length === 1 ? "" : "s"} already current; nothing rewritten.`
              : `Rewrote the package-facts block in ${rewritten.join(", ")}${staged.length === 0 ? "" : " and staged it"}.`,
          data: { root, rewritten, staged },
          transaction: outcome.proof,
        },
      );
    },
  });
}
