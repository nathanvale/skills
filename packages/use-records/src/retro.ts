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
    commands: [patternListCommand(definition, host)],
    installedAddons: [],
  });
}
