import { resolve } from "node:path";
import type { commonCauses, ProgramsCapability } from "agent-cli-kernel";
import { changing, station } from "agent-cli-kernel";
import type { PathParser } from "../shared/programs.ts";
import { checkoutRoot } from "../shared/programs.ts";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import type { SkillsState } from "../shared/state.ts";
import { pendingStep, realPathOf } from "../shared/state.ts";
import { boundedMessage, failureWords } from "../turbo/rules.ts";
import { runTurboTasks } from "../turbo/turbo.ts";
import {
  attemptsFile,
  blockedAttemptLimit,
  blockedAttemptsConfirmed,
  blockedAttemptsSoFar,
  writeBlockedAttempts,
} from "./attempts.ts";

const completed = "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses;
const identity = "skills.stop-gate";
const gateTasks = ["build", "test", "--affected"] as const;
const fixRepair = `fix each failed task (its log file is named above), run bun run tasks build test --affected until it passes, then stop again. After ${String(blockedAttemptLimit)} blocked stops in a row the gate steps aside once.`;
const unconfirmedRepair =
  "Repair: run bun run start -- pending to see the checkout and operation id, check the stop-gate attempt count by hand, then stop again; the next stop gate for that checkout clears the case.";
const unresolvedRepair =
  "Repair: run bun run start -- pending to see which command left an unfinished change to this checkout, and check it by hand. The stop gate for that checkout stays blocked until that case is closed.";

type GateLook =
  | { readonly passed: true; readonly words: string }
  | {
      readonly passed: false;
      readonly words: string;
      readonly output: string;
      readonly repair: string;
    };

async function lookAtTasks(
  programs: ProgramsCapability,
  parsePath: PathParser,
  root: string,
): Promise<GateLook> {
  const ran = await runTurboTasks(programs, parsePath, root, gateTasks);
  if (ran.kind === "passed")
    return { passed: true, words: "turbo run build test --affected passed" };
  if (ran.kind === "missing")
    return {
      passed: false,
      words: `turbo cannot run (${ran.detail})`,
      output: "",
      repair: `run bun install --frozen-lockfile, then stop again. After ${String(blockedAttemptLimit)} blocked stops in a row the gate steps aside once.`,
    };
  return {
    passed: false,
    words: failureWords(ran.failed, ran.note),
    output: ran.output,
    repair: fixRepair,
  };
}

function handoff(reason: string) {
  return {
    handoff: { owner: "human", reason, inspect: [pendingStep] },
  } as const;
}

const stopGateStations = [
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: completed,
    trigger:
      "turbo run build test --affected passed; the blocked count is now 0.",
    guidance: { next: { kind: "done" } },
    repairAction: null,
    independentObservable: "The attempt file holds blockedAttempts 0.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "SUCCESS_STOP_GATE_STEPPED_ASIDE",
    trigger: `The tasks still fail after ${String(blockedAttemptLimit)} blocked stops in a row, so the gate lets this stop through and resets the count.`,
    guidance: {
      next: {
        kind: "instruction",
        text: "Tell the person which tasks still fail; the gate blocks again on the next failing stop.",
      },
    },
    repairAction: null,
    independentObservable:
      "The attempt file held the limit and now holds blockedAttempts 0.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_STOP_GATE_BLOCKED",
    trigger:
      "turbo run build test --affected failed, and the blocked count is below the limit.",
    guidance: {
      handoff: {
        owner: "operator",
        reason: "Affected build or test tasks fail.",
        inspect: [
          {
            kind: "instruction",
            text: "Fix each failed task the message names, then stop again.",
          },
        ],
      },
    },
    repairAction: `Repair: ${fixRepair}`,
    independentObservable: "The attempt file's blockedAttempts went up by one.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_STOP_GATE_UNCONFIRMED",
    trigger: "The attempt count could not be read back after writing it.",
    guidance: handoff("The stop gate's attempt count is not confirmed."),
    repairAction: unconfirmedRepair,
    independentObservable: "The stop-gate.attempts read-back returned false.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_STOP_GATE_HELD",
    trigger: "Another stop gate for this checkout is writing its count.",
    guidance: handoff("Another stop gate for this checkout is running."),
    repairAction:
      "Repair: run bun run start -- pending to see the other stop gate, wait for it to end, then stop again.",
    independentObservable: "The state add-on refused with held-lock.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_STOP_GATE_UNRESOLVED",
    trigger:
      "Another command left an unfinished change to this checkout, which the stop gate cannot supersede.",
    guidance: handoff(
      "Another command left an unfinished change to this checkout.",
    ),
    repairAction: unresolvedRepair,
    independentObservable: "The state add-on refused with unresolved-case.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_STOP_GATE_UNAVAILABLE",
    trigger: "The state folder cannot take a change.",
    guidance: handoff("The state folder cannot take a change."),
    repairAction:
      "Repair: check the state folder (SKILLS_STATE_HOME) the message names is a writable folder, then stop again.",
    independentObservable: "The state add-on refused the transaction.",
  }),
] as const;

function refusalCause(kind: string) {
  if (kind === "held-lock") return "DOMAIN_STOP_GATE_HELD" as const;
  if (kind === "unresolved-case") return "DOMAIN_STOP_GATE_UNRESOLVED" as const;
  return "DOMAIN_STOP_GATE_UNAVAILABLE" as const;
}

function refusalRepair(kind: string): string {
  if (kind === "held-lock")
    return "Repair: run bun run start -- pending to see the other stop gate, wait for it to end, then stop again.";
  if (kind === "unresolved-case") return unresolvedRepair;
  return "Repair: check the state folder (SKILLS_STATE_HOME) is a writable folder, then stop again.";
}

export function stopGateCommand(
  state: SkillsState,
  home: string,
  parsePath: PathParser,
) {
  return changing({
    identity,
    route: ["stop-gate"],
    summary:
      "Claude Code Stop hook: block a stop while turbo run build test --affected fails, stepping aside after three blocked stops in a row.",
    input: {
      arguments: [],
      options: [rootOption],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: { programs: true },
    effectClass: "repository-local",
    effects: ["stop-gate.attempts"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_STOP_GATE_HELD",
    unresolvedCaseCause: "DOMAIN_STOP_GATE_UNRESOLVED",
    stations: stopGateStations,
    run: async (input, context) => {
      const root = realPathOf(resolve(input["--root"] ?? checkoutRoot));
      const looked = await lookAtTasks(context.programs, parsePath, root);
      const file = attemptsFile(home, root);
      let steppingAside = false;
      let after = 0;
      const outcome = await state.transaction(
        context.state,
        {
          command: identity,
          scope: { resources: [{ resource: "checkout", key: root }] },
          facts: { root, passed: looked.passed },
          supersedeUnresolved: true,
        },
        async (transaction) => {
          const before = blockedAttemptsSoFar(file);
          steppingAside = !looked.passed && before >= blockedAttemptLimit;
          after = looked.passed || steppingAside ? 0 : before + 1;
          await transaction.record(
            "stop-gate.attempts",
            () => writeBlockedAttempts(file, root, after),
            () => blockedAttemptsConfirmed(file, root, after),
          );
        },
      );
      if (outcome.kind !== "ran")
        return context.result(
          { commandIdentity: identity, causeCode: refusalCause(outcome.kind) },
          {
            message: `The stop gate did not record this stop for ${root}: ${outcome.kind}. ${refusalRepair(outcome.kind)}`,
            data: null,
            effects: noEffects,
          },
        );
      if (outcome.proof.transactionState === "unchanged")
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_STOP_GATE_UNAVAILABLE",
          },
          {
            message: `The stop gate did not record this stop for ${root}. ${refusalRepair("unavailable")}`,
            data: null,
            effects: noEffects,
          },
        );
      if (outcome.proof.transactionState !== "completed")
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_STOP_GATE_UNCONFIRMED",
          },
          {
            message: `The stop gate wrote ${file} and could not read the count back. ${unconfirmedRepair}`,
            data: null,
            transaction: outcome.proof,
          },
        );
      if (looked.passed)
        return context.result(
          { commandIdentity: identity, causeCode: completed },
          {
            message: `Stop gate passed: ${looked.words}.`,
            data: { root, blockedAttempts: 0 },
            transaction: outcome.proof,
          },
        );
      if (steppingAside)
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "SUCCESS_STOP_GATE_STEPPED_ASIDE",
          },
          {
            message: `Stop gate stepped aside after ${String(blockedAttemptLimit)} blocked stops in a row; still failing: ${looked.words}. The count is back to 0.`,
            data: { root, blockedAttempts: 0, steppedAside: true },
            transaction: outcome.proof,
          },
        );
      return context.result(
        { commandIdentity: identity, causeCode: "DOMAIN_STOP_GATE_BLOCKED" },
        {
          message: boundedMessage(
            `Stop blocked (attempt ${String(after)} of ${String(blockedAttemptLimit)}), failed: ${looked.words}`,
            looked.output,
            looked.repair,
          ),
          data: null,
          transaction: outcome.proof,
        },
      );
    },
  });
}
