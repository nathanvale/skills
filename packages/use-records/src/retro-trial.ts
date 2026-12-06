import { realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ParsedPath } from "agent-cli-kernel";
import { command, station } from "agent-cli-kernel";
import {
  causes,
  noEffects,
  runtimeRepair,
  runtimeStationWords,
  runtimeSupported,
  stationWords,
  succeeded,
} from "./cli-words.ts";
import { readEvalPack } from "./eval-pack.ts";
import type { GitRunner } from "./git-commits.ts";
import { gitRunnerFor } from "./git-commits.ts";
import type { Host } from "./host.ts";
import { calendarDate } from "./recording-switch.ts";
import { ruleChangedBetween } from "./repo-rules.ts";
import type { RetroDefinition } from "./retro-suite.ts";
import { readSuite, resolveSuiteSkills, stateRepair } from "./retro-suite.ts";
import type { CommitPairForCase } from "./trial-report.ts";
import {
  buildTrialReport,
  commitPairsForCases,
  formatTrialReportMessage,
} from "./trial-report.ts";
import { ruleId, skillName } from "./use-record-types.ts";

const trialRepairs = {
  date: "Pass --from and --until as real YYYY-MM-DD calendar dates with --from on or before --until, then run trial report again.",
  repo: "Pass --repo as the absolute path of an existing git repository checkout, then run trial report again.",
  pack: "Create the eval pack folder or pass an existing one with --pack, then run trial report again.",
  pins: "Rerun the affected eval case trials with one matching model, harness and turnLimit, remove stale mixed results, and run trial report again.",
} as const;

function resolveDirectory(path: string): string | null {
  try {
    const resolved = realpathSync(path);
    return statSync(resolved).isDirectory() ? resolved : null;
  } catch {
    return null;
  }
}

async function resolveChangedRules(
  pairs: readonly CommitPairForCase[],
  git: GitRunner,
): Promise<ReadonlySet<string>> {
  const changed = new Set<string>();
  for (const pair of pairs) {
    const parsedSkill = skillName(pair.skill);
    const parsedRule = ruleId(pair.rule);
    if (!parsedSkill.ok || !parsedRule.ok) continue;
    const differed = await ruleChangedBetween({
      git,
      oldCommit: pair.oldCommit,
      newCommit: pair.newCommit,
      skill: parsedSkill.value,
      rule: parsedRule.value,
    });
    if (differed) changed.add(`${pair.skill}:${pair.rule}`);
  }
  return changed;
}

function makeTrialReportCommand(
  definition: RetroDefinition,
  host: Host,
  parsePath: (value: string) => ParsedPath,
) {
  const identity = "skills-retro.trial.report";
  const refusal = (
    causeCode:
      | "DOMAIN_RETRO_STATE_ROOT_INVALID"
      | "DOMAIN_TRIAL_DATE_INVALID"
      | "DOMAIN_TRIAL_REPO_MISSING"
      | "DOMAIN_RETRO_PACK_MISSING"
      | "DOMAIN_TRIAL_MIXED_PINS",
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
      independentObservable: "No trial report was produced.",
    });

  return command({
    identity,
    route: ["trial", "report"],
    summary:
      "Print trial totals from use records in [--from, --until], skill rule text at git commits in --repo, and eval results in --pack.",
    input: {
      arguments: [],
      options: [
        {
          name: "--from",
          aliases: [],
          summary: "Inclusive start date (YYYY-MM-DD, Australia/Melbourne).",
          required: true,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 10,
            maxLength: 10,
            choices: null,
            pattern: "^\\d{4}-\\d{2}-\\d{2}$",
          },
        },
        {
          name: "--until",
          aliases: [],
          summary: "Inclusive end date (YYYY-MM-DD, Australia/Melbourne).",
          required: true,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 10,
            maxLength: 10,
            choices: null,
            pattern: "^\\d{4}-\\d{2}-\\d{2}$",
          },
        },
        {
          name: "--repo",
          aliases: [],
          summary: "Absolute path to the skills repository checkout.",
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
        {
          name: "--pack",
          aliases: [],
          summary:
            "Absolute path to the eval pack folder; defaults to <repo>/evals/skill-rules.",
          required: false,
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
    capabilities: { programs: true },
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: identity,
        causeCode: succeeded,
        trigger:
          "Use records, repo skill commits and eval pack results were read and judged.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable:
          "The data holds the trial totals, verdicts, rules changed and unchecked patterns.",
      }),
      refusal(
        "DOMAIN_RETRO_STATE_ROOT_INVALID",
        "NATHANVALE_SKILLS_STATE_HOME is relative, or no absolute state folder can be found.",
        stateRepair,
      ),
      refusal(
        "DOMAIN_TRIAL_DATE_INVALID",
        "--from or --until is not a real calendar date, or --from is after --until.",
        trialRepairs.date,
      ),
      refusal(
        "DOMAIN_TRIAL_REPO_MISSING",
        "--repo does not resolve to an existing folder.",
        trialRepairs.repo,
      ),
      refusal(
        "DOMAIN_RETRO_PACK_MISSING",
        "--pack (or default <repo>/evals/skill-rules) does not resolve to an existing folder.",
        trialRepairs.pack,
      ),
      refusal(
        "DOMAIN_TRIAL_MIXED_PINS",
        "Eval trial results for a case mix model, harness or turnLimit pins.",
        trialRepairs.pins,
      ),
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: async (input, context) => {
      const refuse = (
        causeCode:
          | "DOMAIN_RUNTIME_UNSUPPORTED"
          | "DOMAIN_RETRO_STATE_ROOT_INVALID"
          | "DOMAIN_TRIAL_DATE_INVALID"
          | "DOMAIN_TRIAL_REPO_MISSING"
          | "DOMAIN_RETRO_PACK_MISSING"
          | "DOMAIN_TRIAL_MIXED_PINS",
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

      const from = calendarDate(input["--from"]);
      if (!from.ok)
        return refuse(
          "DOMAIN_TRIAL_DATE_INVALID",
          `--from: ${from.reason} Repair: ${trialRepairs.date}`,
        );
      const until = calendarDate(input["--until"]);
      if (!until.ok)
        return refuse(
          "DOMAIN_TRIAL_DATE_INVALID",
          `--until: ${until.reason} Repair: ${trialRepairs.date}`,
        );
      if (from.value.value > until.value.value)
        return refuse(
          "DOMAIN_TRIAL_DATE_INVALID",
          `--from (${from.value.value}) is after --until (${until.value.value}). Repair: ${trialRepairs.date}`,
        );

      const resolvedRepo = resolveDirectory(input["--repo"]);
      if (resolvedRepo === null)
        return refuse(
          "DOMAIN_TRIAL_REPO_MISSING",
          `${input["--repo"]} is not an existing folder. Repair: ${trialRepairs.repo}`,
        );
      const rawPack =
        input["--pack"] ?? join(resolvedRepo, "evals", "skill-rules");
      const resolvedPack = resolveDirectory(rawPack);
      if (resolvedPack === null)
        return refuse(
          "DOMAIN_RETRO_PACK_MISSING",
          `${rawPack} is not an existing folder. Repair: ${trialRepairs.pack}`,
        );

      const skills = resolveSuiteSkills(definition, host);
      const suite = readSuite(host.stateRoot.root, skills, host);
      const pack = readEvalPack(resolvedPack, host.files);
      const git =
        host.gitFor?.(resolvedRepo) ??
        gitRunnerFor(
          context.programs,
          parsePath,
          resolvedRepo,
          host.gitPath,
          host.envPath,
        );
      const changedRules = await resolveChangedRules(
        commitPairsForCases(pack.cases),
        git,
      );
      const built = buildTrialReport({
        from: from.value,
        until: until.value,
        records: suite.records,
        cases: pack.cases,
        changedRules,
      });
      if (!built.ok) {
        const pinsText = built.observedPins
          .map(
            (pins) =>
              `${pins.model}/${pins.harness}/turns=${String(pins.turnLimit.value)}`,
          )
          .join(", ");
        return refuse(
          "DOMAIN_TRIAL_MIXED_PINS",
          `Mixed pins in ${built.caseId}: ${pinsText}. Repair: ${trialRepairs.pins}`,
        );
      }

      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: formatTrialReportMessage(built.report),
          data: {
            stateRoot: host.stateRoot.root,
            repo: resolvedRepo,
            pack: pack.packRoot,
            folders: suite.folders,
            refusedResults: pack.refusedResults,
            ...built.report,
          },
          effects: noEffects,
        },
      );
    },
  });
}

export function trialReportCommand(
  definition: RetroDefinition,
  host: Host,
  parsePath: (value: string) => ParsedPath,
): ReturnType<typeof makeTrialReportCommand> {
  return makeTrialReportCommand(definition, host, parsePath);
}
