import { command } from "agent-cli-kernel";
import type { commonCauses } from "agent-cli-kernel";
import type { Milliseconds } from "./brands.ts";
import { UNAUTHENTICATED_BATCH_LIMIT } from "./doctor.ts";
import type { PathBoundary, ScreenPorts } from "./ports.ts";
import { deduplicateCandidates, parseCandidatesText } from "./rules.ts";
import type {
  NameCandidate,
  PrimaryRegistry,
  RawNameCandidate,
} from "./rules.ts";
import { runKnockoutScreen } from "./run.ts";
import { buildScreenStations } from "./stations.ts";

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

async function readCandidateSource(
  inputPath: string,
  ports: ScreenPorts,
): Promise<
  { readonly ok: true; readonly text: string } | { readonly ok: false }
> {
  return inputPath === "-"
    ? await ports.readStdin()
    : ports.readTextFile(inputPath);
}

async function loadCandidates(options: {
  readonly names: readonly string[] | undefined;
  readonly inputPath: string | undefined;
  readonly retryRecheck: boolean;
  readonly ports: ScreenPorts;
}): Promise<LoadedCandidates> {
  const combined: RawNameCandidate[] = [...collectInlineEntries(options.names)];
  if (options.inputPath !== undefined) {
    const fileResult = await readCandidateSource(
      options.inputPath,
      options.ports,
    );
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
      const loaded = await loadCandidates({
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

export function createScreenCommand(
  deps: ScreenCommandDeps,
): ReturnType<typeof makeScreenCommand> {
  return makeScreenCommand(deps);
}
