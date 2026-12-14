import { command } from "agent-cli-kernel";
import type { commonCauses } from "agent-cli-kernel";
import type {
  GitHubTokenResolution,
  PathBoundary,
  ScreenPorts,
} from "./ports.ts";
import { buildDoctorStations } from "./stations.ts";

const OK_CAUSE = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const SCHEMA_VERSION = 1;
const NO_EFFECTS = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

export const UNAUTHENTICATED_BATCH_LIMIT = 30;

type DoctorCheckName = "github-auth" | "manpage-tool" | "path-index";
type DoctorStatus = "ok" | "warn" | "fail" | "skipped";

type DoctorFinding =
  | {
      readonly check: DoctorCheckName;
      readonly status: "ok" | "skipped";
      readonly cause: string;
    }
  | {
      readonly check: DoctorCheckName;
      readonly status: "warn" | "fail";
      readonly cause: string;
      readonly repair: string;
    };

const STATUS_RANK: Readonly<Record<DoctorStatus, number>> = {
  skipped: 0,
  ok: 1,
  warn: 2,
  fail: 3,
};

function computeWorstStatus(findings: readonly DoctorFinding[]): DoctorStatus {
  let worst: DoctorStatus = "skipped";
  for (const finding of findings) {
    if (STATUS_RANK[finding.status] > STATUS_RANK[worst]) {
      worst = finding.status;
    }
  }
  return worst;
}

function buildDoctorChecks(options: {
  readonly ghAuth: GitHubTokenResolution;
  readonly manAvailable: boolean;
  readonly pathBinaryCount: number;
}): readonly DoctorFinding[] {
  const githubCheck: DoctorFinding =
    options.ghAuth.status === "authenticated"
      ? {
          check: "github-auth",
          status: "ok",
          cause: `authenticated-via-${options.ghAuth.source}`,
        }
      : {
          check: "github-auth",
          status: "warn",
          cause: "github-unauthenticated",
          repair:
            "Export GH_TOKEN or run gh auth login before screening more than 30 candidates.",
        };
  const manCheck: DoctorFinding = options.manAvailable
    ? { check: "manpage-tool", status: "ok", cause: "man-available" }
    : {
        check: "manpage-tool",
        status: "warn",
        cause: "man-missing",
        repair:
          "Install man(1) or ensure it is on PATH to enable manpage collision checks.",
      };
  const pathCheck: DoctorFinding =
    options.pathBinaryCount > 0
      ? { check: "path-index", status: "ok", cause: "path-binaries-indexed" }
      : {
          check: "path-index",
          status: "warn",
          cause: "path-empty",
          repair:
            "Ensure PATH includes standard executable directories before running screen.",
        };
  return [githubCheck, manCheck, pathCheck];
}

type DoctorCommandDeps = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly ports: ScreenPorts;
  readonly getBoundary: () => PathBoundary;
};

function makeDoctorCommand(deps: DoctorCommandDeps) {
  return command({
    identity: "product-naming.doctor",
    route: ["doctor"],
    summary:
      "Inspect GitHub authentication, man(1) availability, and PATH binary indexing before screening.",
    input: {
      arguments: [],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
      options: [],
    },
    capabilities: { programs: true },
    stations: buildDoctorStations(),
    run: async (_input, context) => {
      const boundary = deps.getBoundary();
      const ghAuth = await deps.ports.resolveGitHubToken({
        env: deps.env,
        programs: context.programs,
        boundary,
      });
      const ghAvailable = deps.ports.hasExecutable({
        name: "gh",
        env: deps.env,
        boundary,
      });
      const manAvailable = deps.ports.hasExecutable({
        name: "man",
        env: deps.env,
        boundary,
      });
      const pathBinaryCount = deps.ports.listPathBinaries(deps.env).size;
      const checks = buildDoctorChecks({
        ghAuth,
        manAvailable,
        pathBinaryCount,
      });
      const worst = computeWorstStatus(checks);
      const githubTokenSource =
        ghAuth.status === "authenticated" ? ghAuth.source : "none";
      const readyForLargeBatch = ghAuth.status === "authenticated";

      return context.result(
        {
          commandIdentity: "product-naming.doctor",
          causeCode: OK_CAUSE,
        },
        {
          message: `Doctor finished with worst status: ${worst}.`,
          data: {
            schemaVersion: SCHEMA_VERSION,
            worst,
            checks,
            githubAuth: ghAuth.status,
            githubTokenSource,
            ghAvailable,
            manAvailable,
            pathBinaryCount,
            unauthenticatedBatchLimit: UNAUTHENTICATED_BATCH_LIMIT,
            readyForLargeBatch,
          },
          effects: NO_EFFECTS,
        },
      );
    },
  });
}

export function createDoctorCommand(
  deps: DoctorCommandDeps,
): ReturnType<typeof makeDoctorCommand> {
  return makeDoctorCommand(deps);
}
