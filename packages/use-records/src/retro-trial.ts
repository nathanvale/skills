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
import { gitRunnerFor } from "./git-commits.ts";
import type { Host } from "./host.ts";
import { calendarDate } from "./recording-switch.ts";
import type { RepoRulesFailure } from "./repo-rules.ts";
import { resolveChangedRules } from "./repo-rules.ts";
import type { RetroDefinition } from "./retro-suite.ts";
import {
  readSuite,
  resolveRetroHost,
  resolveSuiteSkills,
  stateRepair,
} from "./retro-suite.ts";
import type { TrialReportRefusal } from "./trial-report.ts";
import {
  buildTrialReport,
  commitPairsForCases,
  formatTrialReportMessage,
  referencedCommitsForCases,
} from "./trial-report.ts";

const trialRepairs = {
  date: "Pass --from and --until as real YYYY-MM-DD calendar dates with --from on or before --until, then run trial report again.",
  repo: "Pass --repo as the absolute path of an existing git repository checkout, then run trial report again.",
  git: "Verify git is installed, --repo is a healthy git repository, and every referenced commit is fetched, then run trial report again.",
  pack: "Create the eval pack folder or pass an existing one with --pack, then run trial report again.",
  results:
    "Fix or remove every refused file or symlink under the eval pack's results folders, then run trial report again.",
  pins: "Rerun the affected eval case trials with one matching model, harness and turnLimit, remove stale mixed results, and run trial report again.",
  commits:
    "Remove stale trials from earlier commits so each arm shares one commit SHA, then run trial report again.",
  excessTrials:
    "Keep at most 5 trials per arm in each case's results folder, then run trial report again.",
} as const;

function resolveDirectory(path: string): string | null {
  try {
    const resolved = realpathSync(path);
    return statSync(resolved).isDirectory() ? resolved : null;
  } catch {
    return null;
  }
}

function mapRepoRulesFailure(
  resolvedRepo: string,
  failure: RepoRulesFailure,
): {
  readonly causeCode:
    | "DOMAIN_TRIAL_REPO_NOT_GIT"
    | "DOMAIN_TRIAL_COMMIT_MISSING"
    | "DOMAIN_TRIAL_GIT_FAILED";
  readonly message: string;
} {
  switch (failure.kind) {
    case "not-git-repo":
      return {
        causeCode: "DOMAIN_TRIAL_REPO_NOT_GIT",
        message: `${resolvedRepo} is not a git repository: ${failure.detail} Repair: ${trialRepairs.repo}`,
      };
    case "commit-missing":
      return {
        causeCode: "DOMAIN_TRIAL_COMMIT_MISSING",
        message: `${failure.detail} Repair: ${trialRepairs.git}`,
      };
    case "git-failed":
      return {
        causeCode: "DOMAIN_TRIAL_GIT_FAILED",
        message: `Git lookup failed: ${failure.detail} Repair: ${trialRepairs.git}`,
      };
    default: {
      const unhandled: never = failure;
      throw new Error(`Unhandled repo rules error: ${String(unhandled)}`);
    }
  }
}

function mapVerdictRefusal(failure: TrialReportRefusal): {
  readonly causeCode:
    | "DOMAIN_TRIAL_RESULTS_REFUSED"
    | "DOMAIN_TRIAL_MIXED_PINS"
    | "DOMAIN_TRIAL_MIXED_COMMITS"
    | "DOMAIN_TRIAL_EXCESS_TRIALS";
  readonly message: string;
} {
  switch (failure.kind) {
    case "invalid-sibling-arm":
      return {
        causeCode: "DOMAIN_TRIAL_RESULTS_REFUSED",
        message: `Sibling results in ${failure.caseId} must use arm "new" (found ${failure.arm}). Repair: ${trialRepairs.results}`,
      };
    case "mixed-pins": {
      const pinsText = failure.observedPins
        .map(
          (pins) =>
            `${pins.model}/${pins.harness}/turns=${String(pins.turnLimit.value)}`,
        )
        .join(", ");
      return {
        causeCode: "DOMAIN_TRIAL_MIXED_PINS",
        message: `Mixed pins in ${failure.caseId}: ${pinsText}. Repair: ${trialRepairs.pins}`,
      };
    }
    case "mixed-commits":
      return {
        causeCode: "DOMAIN_TRIAL_MIXED_COMMITS",
        message: `Mixed ${failure.arm} commits in ${failure.caseId}: ${failure.observedCommits.join(", ")}. Repair: ${trialRepairs.commits}`,
      };
    case "excess-trials":
      return {
        causeCode: "DOMAIN_TRIAL_EXCESS_TRIALS",
        message: `Excess trials in ${failure.caseId} (${failure.arm} arm has ${String(failure.count)}, expected at most 5). Repair: ${trialRepairs.excessTrials}`,
      };
    default: {
      const unhandled: never = failure;
      throw new Error(`Unhandled verdict refusal: ${String(unhandled)}`);
    }
  }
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
      | "DOMAIN_TRIAL_REPO_NOT_GIT"
      | "DOMAIN_TRIAL_GIT_FAILED"
      | "DOMAIN_TRIAL_COMMIT_MISSING"
      | "DOMAIN_RETRO_PACK_MISSING"
      | "DOMAIN_TRIAL_RESULTS_REFUSED"
      | "DOMAIN_TRIAL_MIXED_PINS"
      | "DOMAIN_TRIAL_MIXED_COMMITS"
      | "DOMAIN_TRIAL_EXCESS_TRIALS",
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
        "DOMAIN_TRIAL_REPO_NOT_GIT",
        "--repo is not a git repository.",
        trialRepairs.repo,
      ),
      refusal(
        "DOMAIN_TRIAL_GIT_FAILED",
        "A git command failed (unavailable, timeout or truncated output).",
        trialRepairs.git,
      ),
      refusal(
        "DOMAIN_TRIAL_COMMIT_MISSING",
        "A commit referenced by an eval result is missing from --repo.",
        trialRepairs.git,
      ),
      refusal(
        "DOMAIN_RETRO_PACK_MISSING",
        "--pack (or default <repo>/evals/skill-rules) does not resolve to an existing folder.",
        trialRepairs.pack,
      ),
      refusal(
        "DOMAIN_TRIAL_RESULTS_REFUSED",
        "One or more files or symlinks under a case results folder were refused.",
        trialRepairs.results,
      ),
      refusal(
        "DOMAIN_TRIAL_MIXED_PINS",
        "Eval trial results for a case mix model, harness or turnLimit pins.",
        trialRepairs.pins,
      ),
      refusal(
        "DOMAIN_TRIAL_MIXED_COMMITS",
        "Eval trial results for an arm or sibling mix commit SHAs.",
        trialRepairs.commits,
      ),
      refusal(
        "DOMAIN_TRIAL_EXCESS_TRIALS",
        "An eval arm holds more than 5 trials.",
        trialRepairs.excessTrials,
      ),
      station(causes, { ...runtimeStationWords, commandIdentity: identity }),
    ],
    run: async (input, context) => {
      const resolvedHost = resolveRetroHost(
        host,
        runtimeSupported,
        runtimeRepair,
      );
      if (!resolvedHost.ok) {
        return context.result(
          { commandIdentity: identity, causeCode: resolvedHost.causeCode },
          { message: resolvedHost.message, data: null, effects: noEffects },
        );
      }

      const refuse = (
        causeCode:
          | "DOMAIN_TRIAL_DATE_INVALID"
          | "DOMAIN_TRIAL_REPO_MISSING"
          | "DOMAIN_TRIAL_REPO_NOT_GIT"
          | "DOMAIN_TRIAL_GIT_FAILED"
          | "DOMAIN_TRIAL_COMMIT_MISSING"
          | "DOMAIN_RETRO_PACK_MISSING"
          | "DOMAIN_TRIAL_RESULTS_REFUSED"
          | "DOMAIN_TRIAL_MIXED_PINS"
          | "DOMAIN_TRIAL_MIXED_COMMITS"
          | "DOMAIN_TRIAL_EXCESS_TRIALS",
        message: string,
      ) =>
        context.result(
          { commandIdentity: identity, causeCode },
          { message, data: null, effects: noEffects },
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
      const suite = readSuite(resolvedHost.stateRoot, skills, host);
      const pack = readEvalPack(resolvedPack, host.files);
      if (pack.refusedResults.length > 0) {
        const refusedSummary = pack.refusedResults
          .map(
            (item) =>
              `${item.caseId}/${item.file} (${item.problem}${item.field === undefined ? "" : `:${item.field}`})`,
          )
          .join(", ");
        return refuse(
          "DOMAIN_TRIAL_RESULTS_REFUSED",
          `Refused eval results: ${refusedSummary}. Repair: ${trialRepairs.results}`,
        );
      }
      const git =
        host.gitFor?.(resolvedRepo) ??
        gitRunnerFor(
          context.programs,
          parsePath,
          resolvedRepo,
          host.gitPath,
          host.envPath,
        );
      const changedResult = await resolveChangedRules(
        commitPairsForCases(pack.cases),
        git,
        referencedCommitsForCases(pack.cases),
      );
      if (!changedResult.ok) {
        const mapped = mapRepoRulesFailure(resolvedRepo, changedResult);
        return refuse(mapped.causeCode, mapped.message);
      }
      const built = buildTrialReport({
        from: from.value,
        until: until.value,
        records: suite.records,
        cases: pack.cases,
        changedRules: changedResult.changed,
      });
      if (!built.ok) {
        const mapped = mapVerdictRefusal(built);
        return refuse(mapped.causeCode, mapped.message);
      }

      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: formatTrialReportMessage(built.report),
          data: {
            stateRoot: resolvedHost.stateRoot,
            repo: resolvedRepo,
            pack: pack.packRoot,
            folders: suite.folders,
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
