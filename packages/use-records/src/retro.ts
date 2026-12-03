import { command, contractFor, station } from "agent-cli-kernel";
import {
  causes,
  noEffects,
  recordsFolder,
  runtimeRepair,
  runtimeStationWords,
  runtimeSupported,
  stationWords,
  succeeded,
} from "./cli-words.ts";
import { draftEvalCase, signaturePattern } from "./draft-eval.ts";
import type { Host } from "./host.ts";
import type { PatternReport } from "./patterns.ts";
import { findPatterns } from "./patterns.ts";
import { recordLog } from "./record-log.ts";
import type { UseRecord } from "./use-record.ts";
import {
  formatUseRecord,
  parseUseRecord,
  recordMaxBytes,
  skillName,
} from "./use-record.ts";

type RetroDefinition = { readonly skills: readonly string[] };

type RefusedFile = {
  readonly name: string;
  readonly problem: "unparseable" | "unknown-format" | "oversized";
};

type FolderReading =
  | {
      readonly skill: string;
      readonly folder: string;
      readonly status: "missing";
    }
  | {
      readonly skill: string;
      readonly folder: string;
      readonly status: "read";
      readonly records: number;
      readonly temps: number;
      readonly refused: readonly RefusedFile[];
    };

type ReadRecord = { readonly name: string; readonly record: UseRecord };

type SuiteReading = {
  readonly folders: readonly FolderReading[];
  readonly records: readonly ReadRecord[];
};

const stateRepair =
  "Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute path, or set HOME, then run skills-retro again.";

function readSuite(
  stateRoot: string,
  skills: readonly string[],
  host: Host,
): SuiteReading {
  const folders: FolderReading[] = [];
  const records: ReadRecord[] = [];
  for (const skill of skills) {
    const folder = recordsFolder(stateRoot, skill);
    const listing = recordLog({
      root: folder,
      format: formatUseRecord,
      parse: parseUseRecord,
      maxBytes: recordMaxBytes,
      files: host.files,
    }).list();
    if (listing.kind === "missing") {
      folders.push({ skill, folder, status: "missing" });
      continue;
    }
    records.push(
      ...listing.records.map((read) => ({
        name: `${skill}/${read.name}`,
        record: read.record,
      })),
    );
    folders.push({
      skill,
      folder,
      status: "read",
      records: listing.records.length,
      temps: listing.temps,
      refused: listing.refused.map((refused) => ({ ...refused })),
    });
  }
  return { folders, records };
}

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function readingWords(folders: readonly FolderReading[]): string {
  const read = folders.flatMap((folder) =>
    folder.status === "read" ? [folder] : [],
  );
  const missing = folders.flatMap((folder) =>
    folder.status === "missing" ? [folder.skill] : [],
  );
  const refused = read.flatMap((folder) => folder.refused);
  const problems = (["unparseable", "oversized", "unknown-format"] as const)
    .map(
      (problem) =>
        [
          problem,
          refused.filter((file) => file.problem === problem).length,
        ] as const,
    )
    .filter(([, count]) => count > 0)
    .map(([problem, count]) => `${String(count)} ${problem}`);
  const temps = read.reduce((total, folder) => total + folder.temps, 0);
  return [
    `${plural(refused.length, "record", "records")} refused${problems.length > 0 ? ` (${problems.join(", ")})` : ""}`,
    `${plural(missing.length, "records folder", "records folders")} missing${missing.length > 0 ? ` (${missing.join(", ")})` : ""}`,
    `${plural(temps, "leftover temp file", "leftover temp files")} ignored`,
  ].join("; ");
}

function reportWords(report: PatternReport, records: number): string {
  return `${plural(report.patterns.length, "pattern", "patterns")}, ${plural(report.candidates.length, "candidate", "candidates")} and ${plural(report.crossSkill.length, "cross-skill pattern", "cross-skill patterns")} from ${plural(records, "record", "records")}`;
}

function patternListCommand(definition: RetroDefinition, host: Host) {
  const identity = "skills-retro.pattern.list";
  return command({
    identity,
    route: ["pattern", "list"],
    summary:
      "List what repeats in the skills' use records: candidates (one session), patterns (the threshold or more sessions), cross-skill patterns, and every record the reader refused.",
    input: {
      arguments: [],
      options: [
        {
          name: "--threshold",
          aliases: [],
          summary:
            "Distinct known sessions a signature needs to be a pattern; 2 when omitted.",
          required: false,
          repeatable: false,
          value: { kind: "integer", minimum: 1, maximum: 1000 },
        },
      ],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: succeeded,
        trigger:
          "Every records folder was read or reported missing, and every record was grouped or reported refused.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable: "The data names every skill folder.",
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
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: (input, context) => {
      if (!runtimeSupported(host.runtimeVersion))
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_RUNTIME_UNSUPPORTED",
          },
          {
            message: `Bun ${host.runtimeVersion} is not supported. Repair: ${runtimeRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      if (!host.stateRoot.ok)
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_RETRO_STATE_ROOT_INVALID",
          },
          {
            message: `${host.stateRoot.variable}: ${host.stateRoot.detail} Repair: ${stateRepair}`,
            data: null,
            effects: noEffects,
          },
        );
      const reading = readSuite(host.stateRoot.root, definition.skills, host);
      const report = findPatterns(reading.records, input["--threshold"] ?? 2);
      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: `${reportWords(report, reading.records.length)}; ${readingWords(reading.folders)}.`,
          data: {
            stateRoot: host.stateRoot.root,
            folders: reading.folders,
            ...report,
          },
          effects: noEffects,
        },
      );
    },
  });
}

const draftRepairs = {
  signature:
    "Pick a signature that skills-retro pattern list reports, then run draft-eval again.",
  pack: "Create the eval pack folder, or pass the path of an existing one with --pack, then run draft-eval again.",
  exists:
    "Edit the existing case, or move it out of the pack, then run draft-eval again.",
  write:
    "Make the pack folder writable by this user, remove the partial case folder named in the message, then run draft-eval again.",
} as const;

function draftEvalCommand(definition: RetroDefinition, host: Host) {
  const identity = "skills-retro.draft-eval";
  const refusal = (
    causeCode:
      | "DOMAIN_RETRO_SIGNATURE_UNKNOWN"
      | "DOMAIN_RETRO_PACK_MISSING"
      | "DOMAIN_RETRO_CASE_EXISTS"
      | "DOMAIN_RETRO_WRITE_FAILED",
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
  return command({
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
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: succeeded,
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
      refusal(
        "DOMAIN_RETRO_WRITE_FAILED",
        "The case folder or one of its files could not be written.",
        draftRepairs.write,
      ),
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: (input, context) => {
      const refuse = (
        causeCode:
          | "DOMAIN_RETRO_STATE_ROOT_INVALID"
          | "DOMAIN_RETRO_SIGNATURE_UNKNOWN"
          | "DOMAIN_RETRO_PACK_MISSING"
          | "DOMAIN_RETRO_CASE_EXISTS"
          | "DOMAIN_RETRO_WRITE_FAILED"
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
      const report = findPatterns(
        readSuite(host.stateRoot.root, definition.skills, host).records,
        1,
      );
      const group = [...report.patterns, ...report.unattributed].find(
        (one) => one.signature === signature,
      );
      if (group === undefined)
        return refuse(
          "DOMAIN_RETRO_SIGNATURE_UNKNOWN",
          `No use record carries ${signature}; nothing was written. Repair: ${draftRepairs.signature}`,
        );
      const drafted = draftEvalCase(input["--pack"], group);
      if (drafted.kind === "pack-missing")
        return refuse(
          "DOMAIN_RETRO_PACK_MISSING",
          `${input["--pack"]} is not a folder; nothing was written. Repair: ${draftRepairs.pack}`,
        );
      if (drafted.kind === "case-exists")
        return refuse(
          "DOMAIN_RETRO_CASE_EXISTS",
          `${drafted.folder} already exists; nothing was written. Repair: ${draftRepairs.exists}`,
        );
      if (drafted.kind === "write-failed")
        return refuse(
          "DOMAIN_RETRO_WRITE_FAILED",
          `Could not write the case in ${drafted.folder} (${drafted.detail}). Repair: ${draftRepairs.write}`,
        );
      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: `Drafted ${drafted.folder} from ${plural(group.records.length, "record", "records")}; write its task before you run it.`,
          data: { folder: drafted.folder, files: [...drafted.files] },
          effects: noEffects,
        },
      );
    },
  });
}

type RetroContract = ReturnType<typeof contractFor>;

export function retroCli(
  definition: RetroDefinition,
  host: Host,
): RetroContract {
  for (const skill of definition.skills) {
    const parsed = skillName(skill);
    if (!parsed.ok) throw new Error(parsed.reason);
  }
  return contractFor({
    cli: "skills-retro",
    causes,
    commands: [
      patternListCommand(definition, host),
      draftEvalCommand(definition, host),
    ],
    installedAddons: [],
  });
}
