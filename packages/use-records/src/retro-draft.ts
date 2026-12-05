import { existsSync } from "node:fs";
import { join } from "node:path";
import { changing, station } from "agent-cli-kernel";
import {
  causes,
  completed,
  noEffects,
  runtimeRepair,
  runtimeStationWords,
  runtimeSupported,
  stationWords,
} from "./cli-words.ts";
import {
  caseFolderPath,
  draftEvalCase,
  isFolder,
  signaturePattern,
} from "./draft-eval.ts";
import type { Host } from "./host.ts";
import { findPatterns } from "./patterns.ts";
import type { RetroState } from "./retro-pending.ts";
import { pendingStep } from "./retro-pending.ts";
import type { FolderReading, RetroDefinition } from "./retro-suite.ts";
import {
  plural,
  readSuite,
  resolveSuiteSkills,
  stateRepair,
} from "./retro-suite.ts";

const draftRepairs = {
  signature:
    "Pick a signature that skills-retro pattern list reports, then run draft-eval again.",
  pack: "Create the eval pack folder, or pass the path of an existing one with --pack, then run draft-eval again.",
  exists:
    "Edit the existing case, or move it out of the pack, then run draft-eval again.",
  write:
    "Make the pack folder writable by this user, remove the partial case folder named in the message, then run draft-eval again.",
  unconfirmed:
    "Run skills-retro pending to see the operation id, then check the pack folder by hand. That case stays blocked until a qualified close exists.",
  held: "Run skills-retro pending to see the other draft-eval run, wait for it to end, then run draft-eval again.",
  unresolved:
    "Run skills-retro pending to inspect the unfinished draft-eval run and check the pack folder by hand before retrying.",
  unavailable:
    "Check that the state folder is an absolute writable folder, then run draft-eval again.",
} as const;

function draftHandoff(reason: string) {
  return {
    handoff: { owner: "human", reason, inspect: [pendingStep] },
  } as const;
}

function refusedSummary(folders: readonly FolderReading[]): string {
  const items = folders.flatMap((folder) =>
    folder.status === "read"
      ? folder.refused.map(
          (file) =>
            `${folder.skill}/${file.name} (${file.problem}${file.field === undefined ? "" : `, field: ${file.field}`})`,
        )
      : [],
  );
  return items.length === 0 ? "" : ` Refused records: ${items.join(", ")}.`;
}

function transactionRefusal(kind: string) {
  if (kind === "held-lock")
    return {
      causeCode: "DOMAIN_RETRO_DRAFT_HELD",
      repair: draftRepairs.held,
    } as const;
  if (kind === "unresolved-case")
    return {
      causeCode: "DOMAIN_RETRO_DRAFT_UNRESOLVED",
      repair: draftRepairs.unresolved,
    } as const;
  return {
    causeCode: "DOMAIN_RETRO_STATE_UNAVAILABLE",
    repair: draftRepairs.unavailable,
  } as const;
}

function makeDraftEvalCommand(
  definition: RetroDefinition,
  host: Host,
  state: RetroState,
) {
  const identity = "skills-retro.draft-eval";
  const refusal = (
    causeCode:
      | "DOMAIN_RETRO_SIGNATURE_UNKNOWN"
      | "DOMAIN_RETRO_PACK_MISSING"
      | "DOMAIN_RETRO_CASE_EXISTS",
    trigger: string,
    repair: string,
  ) =>
    station(causes, {
      ...stationWords,
      commandIdentity: identity,
      causeCode,
      trigger,
      guidance: { next: { kind: "instruction", text: repair } },
      repairAction: `Repair: ${repair}`,
      independentObservable: "The pack gained no case folder.",
    });
  return changing({
    identity,
    route: ["draft-eval"],
    summary:
      "Draft an eval case for one signature: a brief and an answer key in a new folder of the eval pack. Never overwrites a case.",
    input: {
      arguments: [
        {
          name: "signature",
          summary:
            "<skill>:<rule id>:<gap kind>, as skills-retro pattern list reports it.",
          required: true,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 200,
            choices: null,
            pattern: signaturePattern,
          },
        },
      ],
      options: [
        {
          name: "--pack",
          aliases: [],
          summary: "The absolute path of the eval pack folder.",
          required: true,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 2,
            maxLength: 4096,
            choices: null,
            pattern: "/.*",
          },
        },
      ],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
    effectClass: "repository-local",
    effects: ["eval-case.draft"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_RETRO_DRAFT_HELD",
    unresolvedCaseCause: "DOMAIN_RETRO_DRAFT_UNRESOLVED",
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: completed,
        trigger: "A new case folder holds the brief and the answer key.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Write the case's task in brief.md before you run it.",
          },
        },
        repairAction: null,
        independentObservable: "The pack holds one new case folder.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_RETRO_STATE_ROOT_INVALID",
        trigger:
          "NATHANVALE_SKILLS_STATE_HOME is relative, or no absolute state folder can be found.",
        guidance: { next: { kind: "instruction", text: stateRepair } },
        repairAction: `Repair: ${stateRepair}`,
        independentObservable: "No records folder was read.",
      }),
      refusal(
        "DOMAIN_RETRO_SIGNATURE_UNKNOWN",
        "No use record carries the signature.",
        draftRepairs.signature,
      ),
      refusal(
        "DOMAIN_RETRO_PACK_MISSING",
        "The --pack path is not a folder.",
        draftRepairs.pack,
      ),
      refusal(
        "DOMAIN_RETRO_CASE_EXISTS",
        "The pack already holds a folder for this signature.",
        draftRepairs.exists,
      ),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_RETRO_WRITE_FAILED",
        trigger: "The case folder or one of its files could not be written.",
        guidance: draftHandoff(
          "Writing the eval-case draft failed; a partial case folder may remain.",
        ),
        repairAction: `Repair: ${draftRepairs.write}`,
        independentObservable:
          "The pack holds no complete case folder; a partial case folder may remain.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_RETRO_DRAFT_UNCONFIRMED",
        trigger:
          "The case files were written but could not be confirmed on read-back.",
        guidance: draftHandoff(
          "The eval-case draft could not be confirmed on read-back.",
        ),
        repairAction: `Repair: ${draftRepairs.unconfirmed}`,
        independentObservable:
          "Read-back did not confirm both brief.md and answer-key.json in the case folder.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_RETRO_DRAFT_HELD",
        trigger: "Another draft-eval run holds the lock for this case folder.",
        guidance: draftHandoff("Another draft-eval run is in progress."),
        repairAction: `Repair: ${draftRepairs.held}`,
        independentObservable: "The state add-on refused with held-lock.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_RETRO_DRAFT_UNRESOLVED",
        trigger: "An earlier draft-eval run for this case never finished.",
        guidance: draftHandoff("An earlier draft-eval run never finished."),
        repairAction: `Repair: ${draftRepairs.unresolved}`,
        independentObservable: "The state add-on refused with unresolved-case.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: "DOMAIN_RETRO_STATE_UNAVAILABLE",
        trigger: "The state folder cannot take a change.",
        guidance: draftHandoff("The state folder cannot take a change."),
        repairAction: `Repair: ${draftRepairs.unavailable}`,
        independentObservable: "The state add-on refused the transaction.",
      }),
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: async (input, context) => {
      const refuse = (
        causeCode:
          | "DOMAIN_RETRO_STATE_ROOT_INVALID"
          | "DOMAIN_RETRO_SIGNATURE_UNKNOWN"
          | "DOMAIN_RETRO_PACK_MISSING"
          | "DOMAIN_RETRO_CASE_EXISTS"
          | "DOMAIN_RETRO_DRAFT_HELD"
          | "DOMAIN_RETRO_DRAFT_UNRESOLVED"
          | "DOMAIN_RETRO_STATE_UNAVAILABLE"
          | "DOMAIN_RUNTIME_UNSUPPORTED",
        message: string,
      ) =>
        context.result(
          { commandIdentity: identity, causeCode },
          { message, data: null, effects: noEffects },
        );
      if (!runtimeSupported(host.runtimeVersion))
        return refuse(
          "DOMAIN_RUNTIME_UNSUPPORTED",
          `Bun ${host.runtimeVersion} is not supported. Repair: ${runtimeRepair}`,
        );
      if (!host.stateRoot.ok)
        return refuse(
          "DOMAIN_RETRO_STATE_ROOT_INVALID",
          `${host.stateRoot.variable}: ${host.stateRoot.detail} Repair: ${stateRepair}`,
        );
      const signature = input.signature;
      const skills = resolveSuiteSkills(definition, host);
      const suite = readSuite(host.stateRoot.root, skills, host);
      const report = findPatterns(suite.records, 1);
      const group = [...report.patterns, ...report.unattributed].find(
        (one) => one.signature === signature,
      );
      if (group === undefined)
        return refuse(
          "DOMAIN_RETRO_SIGNATURE_UNKNOWN",
          `No use record carries ${signature}; nothing was written.${refusedSummary(suite.folders)} Repair: ${draftRepairs.signature}`,
        );
      if (!isFolder(input["--pack"]))
        return refuse(
          "DOMAIN_RETRO_PACK_MISSING",
          `${input["--pack"]} is not a folder; nothing was written. Repair: ${draftRepairs.pack}`,
        );
      const targetFolder = caseFolderPath(input["--pack"], signature);
      if (existsSync(targetFolder))
        return refuse(
          "DOMAIN_RETRO_CASE_EXISTS",
          `${targetFolder} already exists; nothing was written. Repair: ${draftRepairs.exists}`,
        );
      let drafted: ReturnType<typeof draftEvalCase> | undefined;
      const outcome = await state.transaction(
        context.state,
        {
          command: identity,
          scope: {
            resources: [{ resource: "eval-case", key: targetFolder }],
          },
          facts: { signature, pack: input["--pack"] },
        },
        async (transaction) => {
          await transaction.record(
            "eval-case.draft",
            () => {
              drafted = draftEvalCase(input["--pack"], group);
              return Promise.resolve();
            },
            () =>
              Promise.resolve(
                drafted !== undefined &&
                  (drafted.kind !== "drafted" ||
                    (existsSync(join(drafted.folder, "answer-key.json")) &&
                      existsSync(join(drafted.folder, "brief.md")))),
              ),
          );
        },
      );
      if (outcome.kind !== "ran") {
        const refused = transactionRefusal(outcome.kind);
        return refuse(
          refused.causeCode,
          `No case was drafted (${outcome.kind}). Repair: ${refused.repair}`,
        );
      }
      if (drafted?.kind === "pack-missing")
        return refuse(
          "DOMAIN_RETRO_PACK_MISSING",
          `${input["--pack"]} is not a folder; nothing was written. Repair: ${draftRepairs.pack}`,
        );
      if (drafted?.kind === "case-exists")
        return refuse(
          "DOMAIN_RETRO_CASE_EXISTS",
          `${drafted.folder} already exists; nothing was written. Repair: ${draftRepairs.exists}`,
        );
      if (drafted?.kind === "write-failed")
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_RETRO_WRITE_FAILED",
          },
          {
            message: `Could not write the case in ${targetFolder} (${drafted.detail}). Repair: ${draftRepairs.write}`,
            data: null,
            transaction: outcome.proof,
          },
        );
      if (
        drafted?.kind !== "drafted" ||
        outcome.proof.transactionState !== "completed"
      )
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_RETRO_DRAFT_UNCONFIRMED",
          },
          {
            message: `Could not confirm the case in ${targetFolder}. Repair: ${draftRepairs.unconfirmed}`,
            data: null,
            transaction: outcome.proof,
          },
        );
      return context.result(
        { commandIdentity: identity, causeCode: completed },
        {
          message: `Drafted ${drafted.folder} from ${plural(group.records.length, "record", "records")}; write its task before you run it.`,
          data: { folder: drafted.folder, files: [...drafted.files] },
          transaction: outcome.proof,
        },
      );
    },
  });
}

export function draftEvalCommand(
  definition: RetroDefinition,
  host: Host,
  state: RetroState,
): ReturnType<typeof makeDraftEvalCommand> {
  return makeDraftEvalCommand(definition, host, state);
}
