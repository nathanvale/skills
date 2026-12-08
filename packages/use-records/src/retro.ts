import { join } from "node:path";
import type { ParsedPath } from "agent-cli-kernel";
import { command, contractFor, station } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { stateAddon } from "agent-cli-kernel/addons/state";
import {
  causes,
  noEffects,
  runtimeRepair,
  runtimeStationWords,
  runtimeSupported,
  stationWords,
  succeeded,
} from "./cli-words.ts";
import type { Host } from "./host.ts";
import type { PatternReport } from "./patterns.ts";
import { findPatterns } from "./patterns.ts";
import { draftEvalCommand } from "./retro-draft.ts";
import type { RetroState } from "./retro-pending.ts";
import { pendingCommand, pendingIdentity } from "./retro-pending.ts";
import type { FolderReading, RetroDefinition } from "./retro-suite.ts";
import {
  plural,
  readSuite,
  resolveSuiteSkills,
  stateRepair,
} from "./retro-suite.ts";
import { trialReportCommand } from "./retro-trial.ts";
import { skillName } from "./use-record.ts";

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
      "List what repeats in the skills' use records: candidates (fewer origins than the threshold), patterns (the threshold or more origins), cross-skill patterns, usage baseline, orphans, and every record the reader refused.",
    input: {
      arguments: [],
      options: [
        {
          name: "--threshold",
          aliases: [],
          summary:
            "Distinct origins a signature needs to be a pattern; 2 when omitted.",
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
      const skills = resolveSuiteSkills(definition, host);
      const reading = readSuite(host.stateRoot.root, skills, host);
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

type RetroRuntime = {
  readonly contract: ReturnType<typeof contractFor>;
  readonly setup: {
    readonly addons: {
      readonly programs: ReturnType<typeof programsAddon>;
    };
    readonly emergencyRecord: RetroState["emergencyRecord"];
  };
};

export function retroCli(
  definition: RetroDefinition,
  host: Host,
): RetroRuntime {
  if (definition.skills !== undefined) {
    for (const skill of definition.skills) {
      const parsed = skillName(skill);
      if (!parsed.ok) throw new Error(parsed.reason);
    }
  }
  const state = stateAddon({
    root: host.stateRoot.ok
      ? join(host.stateRoot.root, "skills-retro", "state")
      : "/invalid-state-root",
    report: pendingIdentity,
  });
  const pathBoundary: { parse?: (value: string) => ParsedPath } = {};
  const parsePath = (value: string): ParsedPath => {
    if (pathBoundary.parse === undefined)
      throw new Error("Path boundary read before retroCli contract was built.");
    return pathBoundary.parse(value);
  };
  const contract = contractFor({
    cli: "skills-retro",
    causes,
    commands: [
      patternListCommand(definition, host),
      draftEvalCommand(definition, host, state),
      pendingCommand(state, host),
      trialReportCommand(definition, host, parsePath),
    ],
    state: state.descriptor,
    installedAddons: ["programs", "state"],
  });
  pathBoundary.parse = contract.boundary.path;
  return {
    contract,
    setup: {
      addons: { programs: programsAddon() },
      emergencyRecord: state.emergencyRecord,
    },
  };
}
