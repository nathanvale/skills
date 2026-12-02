import { constants, existsSync, lstatSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import type { commonCauses } from "agent-cli-kernel";
import { changing, station } from "agent-cli-kernel";
import { flakyTestsFile } from "@repo/known-flaky";
import type { PathParser } from "../shared/programs.ts";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
} from "../shared/repository-causes.ts";
import type { SkillsState } from "../shared/state.ts";
import { pendingStep, realPathOf } from "../shared/state.ts";
import {
  detectionFailureStations,
  detectOrRefuse,
  detectionConstraints,
  detectionOptions,
  flakyTestsReport,
  recordWords,
} from "./detection-results.ts";
import { flakyTestsText, recordedAfter, testWords } from "./rules.ts";

const completed = "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses;
const identity = "skills.tests.flaky.record";
const effect = "flaky-tests.write";
const reasonRepair = `fix each named test's root cause and run ${recordWords} again; only if it cannot be fixed now, run ${recordWords} with the same --package or --all and --reason "why it flakes and who will fix it" to list it as known-flaky.`;
const writeNoFollow =
  constants.O_WRONLY |
  constants.O_CREAT |
  constants.O_TRUNC |
  constants.O_NOFOLLOW;

function misplacedFile(root: string, path: string): string | null {
  if (existsSync(path) && !lstatSync(path).isFile())
    return "is a symlink or not a regular file";
  const inside = relative(realPathOf(root), realPathOf(path));
  return inside.startsWith("..") || isAbsolute(inside)
    ? `resolves outside the checkout (${realPathOf(path)})`
    : null;
}

const unresolvedRepair = `Repair: run skills pending to see the operation id, then check ${flakyTestsFile} by hand. It stays blocked until a qualified close exists.`;
const unavailableRepair =
  "Repair: check the state folder (SKILLS_STATE_HOME) is a writable folder, then run tests flaky record again.";
const heldRepair =
  "Repair: wait for the other tests flaky record to end, then run it again.";

function handoff(reason: string) {
  return {
    handoff: { owner: "human", reason, inspect: [pendingStep] },
  } as const;
}

function refusal(kind: string) {
  if (kind === "held-lock")
    return {
      causeCode: "DOMAIN_FLAKY_TESTS_HELD",
      repair: heldRepair,
    } as const;
  if (kind === "unresolved-case")
    return {
      causeCode: "DOMAIN_FLAKY_TESTS_UNRESOLVED",
      repair: unresolvedRepair,
    } as const;
  return {
    causeCode: "DOMAIN_FLAKY_TESTS_UNAVAILABLE",
    repair: unavailableRepair,
  } as const;
}

const reasonOption = {
  name: "--reason",
  aliases: [],
  summary:
    "Why each new flaky test cannot be fixed now; required to add a test to the flaky-tests file.",
  required: false,
  repeatable: false,
  value: {
    kind: "string",
    minLength: 1,
    maxLength: 500,
    choices: null,
    pattern: null,
  },
} as const;

export function flakyTestsRecordCommand(
  state: SkillsState,
  parsePath: PathParser,
) {
  return changing({
    identity,
    route: ["tests", "flaky", "record"],
    summary: `Rerun the tests like tests flaky, then rewrite ${flakyTestsFile}: drop tests that stopped flaking, and add new flaky tests only with --reason.`,
    input: {
      arguments: [],
      options: [...detectionOptions, reasonOption],
      constraints: detectionConstraints,
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: { programs: true },
    effectClass: "repository-local",
    effects: [effect],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_FLAKY_TESTS_HELD",
    unresolvedCaseCause: "DOMAIN_FLAKY_TESTS_UNRESOLVED",
    stations: [
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: completed,
        trigger: `${flakyTestsFile} reads back with healed tests dropped and acknowledged new ones added.`,
        guidance: {
          next: {
            kind: "instruction",
            text: `Commit ${flakyTestsFile} in a reviewed pull request.`,
          },
        },
        repairAction: null,
        independentObservable: `${flakyTestsFile} reads back as written.`,
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_FLAKY_TESTS_REASON_MISSING",
        trigger: "A new test flaked and no --reason acknowledges it.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Fix the named tests, or run tests flaky record again with --reason.",
          },
        },
        repairAction: reasonRepair,
        independentObservable:
          "The reruns found an unlisted flaky test and --reason is absent.",
      }),
      ...detectionFailureStations(identity),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_FLAKY_TESTS_UNCONFIRMED",
        trigger: `The rewritten ${flakyTestsFile} did not read back as written.`,
        guidance: handoff(`The ${flakyTestsFile} rewrite is not confirmed.`),
        repairAction: unresolvedRepair,
        independentObservable: `The ${effect} read-back returned false.`,
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_FLAKY_TESTS_HELD",
        trigger: `Another tests flaky record is rewriting ${flakyTestsFile}.`,
        guidance: handoff("Another tests flaky record is running."),
        repairAction: heldRepair,
        independentObservable: "The state add-on refused with held-lock.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_FLAKY_TESTS_UNRESOLVED",
        trigger: `An earlier tests flaky record of ${flakyTestsFile} never finished.`,
        guidance: handoff("An earlier tests flaky record never finished."),
        repairAction: unresolvedRepair,
        independentObservable: "The state add-on refused with unresolved-case.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_FLAKY_TESTS_UNAVAILABLE",
        trigger: "The state folder cannot take a change.",
        guidance: handoff("The state folder cannot take a change."),
        repairAction: unavailableRepair,
        independentObservable: "The state add-on refused the transaction.",
      }),
    ],
    run: async (input, context) => {
      const found = await detectOrRefuse(
        context.programs,
        parsePath,
        input,
        (failure) =>
          context.result(
            { commandIdentity: identity, causeCode: failure.causeCode },
            failure.facts,
          ),
      );
      if (!found.ok) return found.refusal;
      const { detection } = found;
      const fresh = detection.change.fresh.map(testWords);
      const report = flakyTestsReport(detection);
      const reason = input["--reason"];
      if (fresh.length > 0 && reason === undefined)
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_FLAKY_TESTS_REASON_MISSING",
          },
          {
            message: `Nothing was written: ${String(fresh.length)} new flaky test${fresh.length === 1 ? "" : "s"} (${fresh.join("; ")}) and no --reason. Repair: for ${fresh.join("; ")}, ${reasonRepair}`,
            data: report,
            effects: noEffects,
          },
        );
      const root = detection.root;
      const path = join(root, flakyTestsFile);
      const misplaced = misplacedFile(root, path);
      if (misplaced !== null)
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_FLAKY_TESTS_FILE_UNREADABLE",
          },
          {
            message: `Nothing was written: ${flakyTestsFile} ${misplaced}. Repair: replace ${flakyTestsFile} with a regular file inside this checkout, then run the command again.`,
            data: null,
            effects: noEffects,
          },
        );
      const text = flakyTestsText(
        recordedAfter(detection.recorded, detection.change, reason ?? ""),
      );
      const removed = detection.change.healed.map(testWords);
      const outcome = await state.transaction(
        context.state,
        {
          command: identity,
          scope: {
            resources: [
              { resource: "flaky-tests-file", key: realPathOf(path) },
            ],
          },
          facts: { root, added: fresh, removed },
        },
        async (transaction) => {
          await transaction.record(
            effect,
            async () => {
              await mkdir(dirname(path), { recursive: true });
              await writeFile(path, text, { flag: writeNoFollow });
            },
            async () => (await readFile(path, "utf8")) === text,
          );
        },
      );
      if (outcome.kind !== "ran") {
        const refused = refusal(outcome.kind);
        return context.result(
          { commandIdentity: identity, causeCode: refused.causeCode },
          {
            message: `Nothing was written: ${outcome.kind}. ${refused.repair}`,
            data: null,
            effects: noEffects,
          },
        );
      }
      if (outcome.proof.transactionState === "unchanged")
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_FLAKY_TESTS_UNAVAILABLE",
          },
          {
            message: `Nothing was written. ${unavailableRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      if (outcome.proof.transactionState !== "completed")
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_FLAKY_TESTS_UNCONFIRMED",
          },
          {
            message: `${flakyTestsFile} did not read back as written. ${unresolvedRepair}`,
            data: null,
            transaction: outcome.proof,
          },
        );
      return context.result(
        { commandIdentity: identity, causeCode: completed },
        {
          message: `Wrote ${flakyTestsFile}: ${String(fresh.length)} added, ${String(removed.length)} removed.`,
          data: { ...report, added: fresh, removed },
          transaction: outcome.proof,
        },
      );
    },
  });
}
