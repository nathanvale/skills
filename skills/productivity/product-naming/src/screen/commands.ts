import { command } from "agent-cli-kernel";
import type { commonCauses } from "agent-cli-kernel";
import { parseCandidateName } from "./brands.ts";
import type { CandidateName, Milliseconds } from "./brands.ts";
import { isVisualLookalike } from "./distance.ts";
import { UNAUTHENTICATED_BATCH_LIMIT } from "./doctor.ts";
import { metaphoneKey } from "./metaphone.ts";
import type { PathBoundary, ScreenPorts } from "./ports.ts";
import {
  deduplicateCandidates,
  hygieneFlagsFor,
  parseCandidatesText,
  similarNameVariants,
} from "./rules.ts";
import type {
  NameCandidate,
  PrimaryRegistry,
  RawNameCandidate,
} from "./rules.ts";
import { runKnockoutScreen } from "./run.ts";
import { buildScreenStations, buildVariantsStations } from "./stations.ts";

const OK_CAUSE = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const SCHEMA_VERSION = 1;
const DEFAULT_LIMIT_REPO_CHECKS = 40;
const NO_EFFECTS = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;
const PRIMARY_CHOICES = [
  "npm",
  "pypi",
  "crates",
] as const satisfies readonly PrimaryRegistry[];

const NAME_VALUE = {
  kind: "string",
  minLength: 2,
  maxLength: 64,
  choices: null,
  pattern: "^[^-].*",
} as const;

const INPUT_PATH_VALUE = {
  kind: "string",
  minLength: 1,
  maxLength: 4096,
  choices: null,
  pattern: null,
} as const;

type ScreenCommandDeps = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly ports: ScreenPorts;
  readonly repoSearchDelayMs: Milliseconds;
  readonly getBoundary: () => PathBoundary;
};

function parsePrimary(raw: string | undefined): PrimaryRegistry {
  switch (raw) {
    case undefined:
    case "npm":
      return "npm";
    case "pypi":
      return "pypi";
    case "crates":
      return "crates";
    default:
      throw new Error(`Unexpected primary registry: ${raw}.`);
  }
}

function collectInlineEntries(
  names: readonly string[] | undefined,
): readonly RawNameCandidate[] {
  if (names === undefined) return [];
  const entries: RawNameCandidate[] = [];
  for (const name of names) {
    entries.push({ name, territory: "default" });
  }
  return entries;
}

type NonEmptyCandidates = readonly [NameCandidate, ...NameCandidate[]];

type LoadedCandidates =
  | { readonly ok: true; readonly entries: NonEmptyCandidates }
  | {
      readonly ok: false;
      readonly causeCode:
        | "DOMAIN_PRODUCT_NAMING_INPUT_UNREADABLE"
        | "DOMAIN_PRODUCT_NAMING_INPUT_INVALID"
        | "DOMAIN_PRODUCT_NAMING_NO_CANDIDATES";
      readonly message: string;
    };

function toNonEmptyCandidates(
  entries: readonly NameCandidate[],
): NonEmptyCandidates | null {
  const [first, ...rest] = entries;
  if (first === undefined) return null;
  return [first, ...rest];
}

function readCandidateSource(
  inputPath: string,
  ports: ScreenPorts,
): { readonly ok: true; readonly text: string } | { readonly ok: false } {
  return inputPath === "-" ? ports.readStdin() : ports.readTextFile(inputPath);
}

function loadCandidates(options: {
  readonly names: readonly string[] | undefined;
  readonly inputPath: string | undefined;
  readonly retryRecheck: boolean;
  readonly ports: ScreenPorts;
}): LoadedCandidates {
  const combined: RawNameCandidate[] = [...collectInlineEntries(options.names)];
  if (options.inputPath !== undefined) {
    const fileResult = readCandidateSource(options.inputPath, options.ports);
    if (!fileResult.ok) {
      return {
        ok: false,
        causeCode: "DOMAIN_PRODUCT_NAMING_INPUT_UNREADABLE",
        message:
          options.inputPath === "-"
            ? "Refused: could not read candidate input from stdin."
            : `Refused: could not read candidate input file "${options.inputPath}".`,
      };
    }
    const parsed = parseCandidatesText(fileResult.text, {
      retryRecheck: options.retryRecheck,
    });
    if (!parsed.ok) {
      return {
        ok: false,
        causeCode: "DOMAIN_PRODUCT_NAMING_INPUT_INVALID",
        message: `Refused: ${parsed.reason}`,
      };
    }
    for (const entry of parsed.entries) {
      combined.push({ name: entry.name.value, territory: entry.territory });
    }
  }
  const nonEmpty = toNonEmptyCandidates(deduplicateCandidates(combined));
  if (nonEmpty === null) {
    return {
      ok: false,
      causeCode: "DOMAIN_PRODUCT_NAMING_NO_CANDIDATES",
      message: "Refused: provide at least one valid lowercase candidate name.",
    };
  }
  return { ok: true, entries: nonEmpty };
}

function makeScreenCommand(deps: ScreenCommandDeps) {
  return command({
    identity: "product-naming.screen",
    route: ["screen"],
    summary:
      "Run the automated knockout screen across PATH, Homebrew, registries, GitHub, and RDAP.",
    input: {
      arguments: [],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
      options: [
        {
          name: "--name",
          aliases: [],
          summary: "Name candidate to screen (repeatable).",
          required: false,
          repeatable: true,
          value: NAME_VALUE,
        },
        {
          name: "--input",
          aliases: [],
          summary:
            "Path to a JSON array, territory-to-array map, newline-delimited list, prior screen JSON (with --retry-recheck), or - for stdin.",
          required: false,
          repeatable: false,
          value: INPUT_PATH_VALUE,
        },
        {
          name: "--retry-recheck",
          aliases: [],
          summary:
            "Extract and re-screen needsRecheck entries from a prior screen --json output.",
          required: false,
          repeatable: false,
          value: null,
        },
        {
          name: "--allow-unauthenticated",
          aliases: [],
          summary:
            "Allow screening more than 30 name candidates without GitHub authentication.",
          required: false,
          repeatable: false,
          value: null,
        },
        {
          name: "--primary",
          aliases: [],
          summary:
            "Primary package registry for knockout checks (npm, pypi, or crates).",
          required: false,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 3,
            maxLength: 16,
            choices: PRIMARY_CHOICES,
            pattern: null,
          },
        },
        {
          name: "--skip-brew",
          aliases: [],
          summary: "Skip fetching the Homebrew formulae and casks index.",
          required: false,
          repeatable: false,
          value: null,
        },
        {
          name: "--skip-github-repos",
          aliases: [],
          summary: "Skip paced GitHub exact-name repository searches.",
          required: false,
          repeatable: false,
          value: null,
        },
        {
          name: "--skip-rdap",
          aliases: [],
          summary: "Skip RDAP domain checks (.dev, .app, .sh, .io, .com).",
          required: false,
          repeatable: false,
          value: null,
        },
        {
          name: "--limit-repo-checks",
          aliases: [],
          summary:
            "Maximum preliminary passes to run paced GitHub exact-name repo search against (1 to 100).",
          required: false,
          repeatable: false,
          value: { kind: "integer", minimum: 1, maximum: 100 },
        },
      ],
    },
    capabilities: { programs: true },
    stations: buildScreenStations(),
    run: async (input, context) => {
      const loaded = loadCandidates({
        names: input["--name"],
        inputPath: input["--input"],
        retryRecheck: input["--retry-recheck"] === true,
        ports: deps.ports,
      });
      if (!loaded.ok) {
        return context.result(
          {
            commandIdentity: "product-naming.screen",
            causeCode: loaded.causeCode,
          },
          {
            message: loaded.message,
            data: null,
            effects: NO_EFFECTS,
          },
        );
      }
      const boundary = deps.getBoundary();
      const githubAuth = await deps.ports.resolveGitHubToken({
        env: deps.env,
        programs: context.programs,
        boundary,
      });
      if (
        githubAuth.status === "unauthenticated" &&
        loaded.entries.length > UNAUTHENTICATED_BATCH_LIMIT &&
        input["--allow-unauthenticated"] !== true
      ) {
        return context.result(
          {
            commandIdentity: "product-naming.screen",
            causeCode: "DOMAIN_PRODUCT_NAMING_GITHUB_UNAUTHENTICATED",
          },
          {
            message: `Refused: ${String(loaded.entries.length)} candidates exceed the unauthenticated GitHub limit (${String(UNAUTHENTICATED_BATCH_LIMIT)}). Export GH_TOKEN, run gh auth login, or pass --allow-unauthenticated.`,
            data: null,
            effects: NO_EFFECTS,
          },
        );
      }
      const report = await runKnockoutScreen({
        candidates: loaded.entries,
        primary: parsePrimary(input["--primary"]),
        skipBrew: input["--skip-brew"] === true,
        skipGithubRepos: input["--skip-github-repos"] === true,
        skipRdap: input["--skip-rdap"] === true,
        limitRepoChecks:
          input["--limit-repo-checks"] ?? DEFAULT_LIMIT_REPO_CHECKS,
        repoSearchDelayMs: deps.repoSearchDelayMs,
        githubAuth,
        env: deps.env,
        programs: context.programs,
        boundary,
        ports: deps.ports,
      });
      return context.result(
        {
          commandIdentity: "product-naming.screen",
          causeCode: OK_CAUSE,
        },
        {
          message: `${String(report.survivors.length)} survivors, ${String(report.triage.length)} triage, ${String(report.needsRecheck.length)} needs-recheck, ${String(report.cut.length)} cut of ${String(report.totalCandidates)} candidates.`,
          data: {
            schemaVersion: SCHEMA_VERSION,
            ...report,
          },
          effects: NO_EFFECTS,
        },
      );
    },
  });
}

type KeyedCandidate = {
  readonly name: CandidateName;
  readonly key: string;
};

function findPhoneticCollisions(options: {
  readonly subject: KeyedCandidate;
  readonly peers: readonly KeyedCandidate[];
  readonly selfMatch: "exclude" | "include";
}): readonly string[] {
  if (options.subject.key.length === 0) return [];
  const matches: string[] = [];
  for (const peer of options.peers) {
    if (
      options.selfMatch === "exclude" &&
      peer.name.value === options.subject.name.value
    ) {
      continue;
    }
    if (peer.key === options.subject.key) {
      matches.push(peer.name.value);
    }
  }
  return matches;
}

function findLookalikeCollisions(options: {
  readonly subject: CandidateName;
  readonly peers: readonly KeyedCandidate[];
  readonly selfMatch: "exclude" | "include";
}): readonly string[] {
  const matches: string[] = [];
  for (const peer of options.peers) {
    const identicalMatch =
      options.selfMatch === "include" &&
      peer.name.value === options.subject.value;
    if (
      identicalMatch ||
      isVisualLookalike(options.subject.value, peer.name.value)
    ) {
      matches.push(peer.name.value);
    }
  }
  return matches;
}

function makeVariantsCommand() {
  return command({
    identity: "product-naming.variants",
    route: ["variants"],
    summary:
      "Compute similar-name variants, CarPlay hygiene flags, Metaphone phonetic collisions, and Damerau-Levenshtein lookalikes offline.",
    input: {
      arguments: [],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
      options: [
        {
          name: "--name",
          aliases: [],
          summary: "Name candidate to inspect (repeatable).",
          required: false,
          repeatable: true,
          value: NAME_VALUE,
        },
        {
          name: "--sibling",
          aliases: [],
          summary:
            "Existing sibling product name to test phonetic and visual cohesion against (repeatable).",
          required: false,
          repeatable: true,
          value: NAME_VALUE,
        },
      ],
    },
    capabilities: {},
    stations: buildVariantsStations(),
    run: (input, context) => {
      const candidates = deduplicateCandidates(
        collectInlineEntries(input["--name"]),
      );
      if (candidates.length === 0) {
        return context.result(
          {
            commandIdentity: "product-naming.variants",
            causeCode: "DOMAIN_PRODUCT_NAMING_NO_CANDIDATES",
          },
          {
            message:
              "Refused: provide at least one valid lowercase candidate via --name.",
            data: null,
            effects: NO_EFFECTS,
          },
        );
      }
      const siblings: KeyedCandidate[] = [];
      for (const rawSibling of input["--sibling"] ?? []) {
        const parsed = parseCandidateName(rawSibling);
        if (parsed !== null) {
          siblings.push({ name: parsed, key: metaphoneKey(parsed.value) });
        }
      }
      const candidateKeys: readonly KeyedCandidate[] = candidates.map(
        (entry) => ({
          name: entry.name,
          key: metaphoneKey(entry.name.value),
        }),
      );
      const items = candidateKeys.map((entry) => ({
        name: entry.name.value,
        length: entry.name.value.length,
        metaphone: entry.key,
        hygieneFlags: hygieneFlagsFor(entry.name.value),
        similarNameVariants: similarNameVariants(entry.name),
        phoneticPeerCollisions: findPhoneticCollisions({
          subject: entry,
          peers: candidateKeys,
          selfMatch: "exclude",
        }),
        phoneticSiblingCollisions: findPhoneticCollisions({
          subject: entry,
          peers: siblings,
          selfMatch: "include",
        }),
        lookalikePeerCollisions: findLookalikeCollisions({
          subject: entry.name,
          peers: candidateKeys,
          selfMatch: "exclude",
        }),
        lookalikeSiblingCollisions: findLookalikeCollisions({
          subject: entry.name,
          peers: siblings,
          selfMatch: "include",
        }),
      }));
      return context.result(
        {
          commandIdentity: "product-naming.variants",
          causeCode: OK_CAUSE,
        },
        {
          message: `Inspected ${String(items.length)} name candidates.`,
          data: {
            schemaVersion: SCHEMA_VERSION,
            items,
          },
          effects: NO_EFFECTS,
        },
      );
    },
  });
}

export function createScreenCommand(
  deps: ScreenCommandDeps,
): ReturnType<typeof makeScreenCommand> {
  return makeScreenCommand(deps);
}

export function createVariantsCommand(): ReturnType<
  typeof makeVariantsCommand
> {
  return makeVariantsCommand();
}
