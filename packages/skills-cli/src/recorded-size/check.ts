import { join, resolve } from "node:path";
import type { commonCauses } from "agent-cli-kernel";
import { command, station } from "agent-cli-kernel";
import type { PathParser } from "../shared/programs.ts";
import { checkoutRoot } from "../shared/programs.ts";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import { parseFallowFindings } from "./fallow-output.ts";
import type { Git } from "./git.ts";
import { gitIn, readPair, readRenames, resolveCommit } from "./git.ts";
import type { Fallow } from "./measure.ts";
import { measureAtBaseSettings, requireFallow } from "./measure.ts";
import type { Revisions } from "./rules.ts";
import {
  eslintFile,
  healthFile,
  healthRefusalFor,
  parseHealthHits,
  parseSuppressionCounts,
  RecordedSizeRefusal,
  recordedIdentities,
  suppressionRefusals,
} from "./rules.ts";

const succeeded = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const identity = "skills.recorded-size.check";
const approvedRepair = `Shrink the grown function or file, or fix the lint error, or make a reviewed change that gives its entry in ${healthFile} or ${eslintFile} a new "approved" field naming the ticket or pull request and its reason.`;

const textValue = (maxLength: number) =>
  ({
    kind: "string",
    minLength: 1,
    maxLength,
    choices: null,
    pattern: null,
  }) as const;

type Comparison = {
  readonly grown: string[];
  readonly recordedIdentities: number;
};

async function compareHealthSizes(
  git: Git,
  fallow: Fallow,
  revisions: Revisions,
  commits: Revisions,
): Promise<Comparison> {
  const [baseHealth, headHealth] = await readPair(
    git,
    revisions,
    healthFile,
    parseHealthHits,
  );
  const identities =
    baseHealth === undefined ? [] : recordedIdentities(baseHealth);
  if (baseHealth === undefined || identities.length === 0)
    return { grown: [], recordedIdentities: 0 };
  requireFallow(fallow.path);
  const output = await measureAtBaseSettings(
    git,
    fallow,
    commits.base,
    commits.head,
  );
  const data = {
    revisions,
    baseHealth,
    headHealth,
    baseMetrics: parseFallowFindings(output.base, commits.base),
    headMetrics: parseFallowFindings(output.head, commits.head),
    renames: await readRenames(git, commits.base, commits.head),
  };
  return {
    grown: identities.flatMap((id) => healthRefusalFor(id, data) ?? []),
    recordedIdentities: identities.length,
  };
}

async function compare(
  git: Git,
  fallow: Fallow,
  revisions: Revisions,
): Promise<Comparison> {
  const commits = {
    base: await resolveCommit(git, revisions.base),
    head: await resolveCommit(git, revisions.head),
  };
  const health = await compareHealthSizes(git, fallow, revisions, commits);
  const [baseTable, headTable] = await readPair(
    git,
    revisions,
    eslintFile,
    parseSuppressionCounts,
  );
  return {
    grown: [
      ...health.grown,
      ...suppressionRefusals(baseTable, headTable, revisions),
    ],
    recordedIdentities: health.recordedIdentities,
  };
}

export function recordedSizeCheckCommand(parsePath: PathParser) {
  return command({
    identity,
    route: ["recorded-size", "check"],
    summary: `Refuse a change that grows a size recorded in ${healthFile} or ${eslintFile} without a new approved reason.`,
    input: {
      arguments: [],
      options: [
        {
          name: "--base",
          aliases: [],
          summary: "Git revision the recorded sizes are compared from.",
          required: true,
          repeatable: false,
          value: textValue(256),
        },
        {
          name: "--head",
          aliases: [],
          summary:
            "Git revision the recorded sizes are compared to (default HEAD).",
          required: false,
          repeatable: false,
          value: textValue(256),
        },
        rootOption,
        {
          name: "--fallow",
          aliases: [],
          summary:
            "Path to the fallow program (default node_modules/.bin/fallow under the root).",
          required: false,
          repeatable: false,
          value: textValue(4096),
        },
      ],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: { programs: true },
    stations: [
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: succeeded,
        trigger:
          "No recorded function, file or suppression count grew from base to head, or each growth gained a new approved reason.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable:
          "fallow health at the base settings reports no recorded identity larger at head than at base.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_RECORDED_SIZE_GREW",
        trigger:
          "A recorded function, file or eslint suppression count grew from base to head without a new approved reason.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Shrink what grew, or record a reviewed approved reason, then run recorded-size check again.",
          },
        },
        repairAction: approvedRepair,
        independentObservable:
          "fallow health or recorded-hits/eslint-suppressions.json shows a larger value at head than at base for a recorded entry.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_RECORDED_SIZE_GIT_FAILED",
        trigger:
          "git could not resolve a revision, read a recorded file, list renames or check out a tree.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Fetch both revisions with full history, then run recorded-size check again.",
          },
        },
        repairAction:
          "Fetch both revisions with full history (unshallow a shallow clone), or run git fsck, then run recorded-size check again.",
        independentObservable: "A git command the check runs exited non-zero.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_RECORDED_SIZE_FILE_INVALID",
        trigger: `${healthFile} or ${eslintFile} at base or head is not valid JSON or not the shape fallow and eslint write.`,
        guidance: {
          next: {
            kind: "instruction",
            text: "Restore the recorded file's shape, then run recorded-size check again.",
          },
        },
        repairAction:
          "Restore valid JSON in the shape fallow or eslint writes, then run recorded-size check again.",
        independentObservable:
          "JSON.parse or the shape check fails on the committed recorded file.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_RECORDED_SIZE_SETTINGS_INVALID",
        trigger:
          "The base revision's fallow settings file, or a file it extends, cannot be read as settings inside the repository.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Fix the base revision's fallow settings file, then run recorded-size check again.",
          },
        },
        repairAction:
          "Commit the fallow settings file and every file it extends as regular UTF-8 files inside the repository, then run recorded-size check again.",
        independentObservable:
          "The base settings file fails to decode, parse or resolve its extends chain.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_RECORDED_SIZE_FALLOW_FAILED",
        trigger:
          "fallow exited non-zero, timed out, or wrote a report the check cannot read.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Install the pinned fallow, then run recorded-size check again.",
          },
        },
        repairAction:
          "Run bun install --frozen-lockfile and verify .fallowrc.json, then run recorded-size check again.",
        independentObservable:
          "A fallow run exited non-zero or its JSON report fails the shape check.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_PROGRAM_MISSING",
        trigger: "git is not on PATH, or no program is at the fallow path.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Install git and the pinned fallow, then run recorded-size check again.",
          },
        },
        repairAction:
          "Install git so it is on PATH and run bun install --frozen-lockfile, then run recorded-size check again.",
        independentObservable:
          "Bun.which('git') returns null, or the fallow path does not exist.",
      }),
    ],
    run: async (input, context) => {
      const root = resolve(input["--root"] ?? checkoutRoot);
      const revisions = {
        base: input["--base"],
        head: input["--head"] ?? "HEAD",
      };
      const fallow = {
        programs: context.programs,
        path: parsePath(
          resolve(
            input["--fallow"] ?? join(root, "node_modules", ".bin", "fallow"),
          ),
        ),
      };
      try {
        const git = gitIn(context.programs, parsePath, root);
        const { grown, recordedIdentities } = await compare(
          git,
          fallow,
          revisions,
        );
        if (grown.length > 0)
          return context.result(
            {
              commandIdentity: identity,
              causeCode: "DOMAIN_RECORDED_SIZE_GREW",
            },
            {
              message: `${String(grown.length)} recorded size(s) grew: ${grown.join(" ")}`,
              data: { grown },
              effects: noEffects,
            },
          );
        return context.result(
          { commandIdentity: identity, causeCode: succeeded },
          {
            message: `No recorded size grew from ${revisions.base} to ${revisions.head} (${String(recordedIdentities)} recorded health identities).`,
            data: { ...revisions, recordedIdentities },
            effects: noEffects,
          },
        );
      } catch (error) {
        if (!(error instanceof RecordedSizeRefusal)) throw error;
        return context.result(
          { commandIdentity: identity, causeCode: error.causeCode },
          { message: error.message, data: null, effects: noEffects },
        );
      }
    },
  });
}
