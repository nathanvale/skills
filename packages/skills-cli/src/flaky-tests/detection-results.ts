import { station } from "agent-cli-kernel";
import { flakyTestsFile } from "@repo/known-flaky";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import type { ProgramsCapability } from "agent-cli-kernel";
import type { PathParser } from "../shared/programs.ts";
import type { Detection, DetectionInput } from "./rerun.ts";
import { detectFlakyTests, rerunCount } from "./rerun.ts";

const packageOption = {
  name: "--package",
  aliases: [],
  summary:
    "Rerun this workspace package's tests, such as @repo/skills-cli (repeatable).",
  required: false,
  repeatable: true,
  value: {
    kind: "string",
    minLength: 1,
    maxLength: 214,
    choices: null,
    pattern: null,
  },
} as const;

const allOption = {
  name: "--all",
  aliases: [],
  summary:
    "Rerun every workspace package whose test script runs test-run (takes minutes).",
  required: false,
  repeatable: false,
  value: null,
} as const;

export const detectionOptions = [rootOption, packageOption, allOption] as const;

export const detectionConstraints = [
  { kind: "exclusive", members: ["--all", "--package"] },
] as const;

export const recordWords = "skills tests flaky record";

const runFailedRepair = `run the named package's tests with bun run test in its folder, repair what stops bun test from writing its JUnit report, then run the command again.`;
const scopeMissingRepair =
  "pass --all to rerun every package with tests, or --package <name> for one, then run the command again.";
const packageUnknownRepair =
  "name a workspace package whose test script runs test-run, as skills list or bun pm ls shows, then run the command again.";
const fileUnreadableRepair = `restore ${flakyTestsFile} from git, or remove it so the next ${recordWords} writes it again.`;

export function detectionFailureStations<Identity extends string>(
  identity: Identity,
) {
  return [
    station(repositoryCauses, {
      ...readOnlyStation,
      commandIdentity: identity,
      causeCode: "DOMAIN_FLAKY_TESTS_SCOPE_MISSING",
      trigger: "Neither --all nor --package names which packages to rerun.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Pass --all or --package, then run the command again.",
        },
      },
      repairAction: scopeMissingRepair,
      independentObservable: "The invocation carries neither option.",
    }),
    station(repositoryCauses, {
      ...readOnlyStation,
      commandIdentity: identity,
      causeCode: "DOMAIN_FLAKY_TESTS_RUN_FAILED",
      trigger: `bun test --rerun-each ${String(rerunCount)} wrote no JUnit report for a package, or timed out.`,
      guidance: {
        next: {
          kind: "instruction",
          text: "Repair the package's test run the message names, then run the command again.",
        },
      },
      repairAction: runFailedRepair,
      independentObservable: "The package's JUnit report file is missing.",
    }),
    station(repositoryCauses, {
      ...readOnlyStation,
      commandIdentity: identity,
      causeCode: "DOMAIN_FLAKY_TESTS_PACKAGE_UNKNOWN",
      trigger:
        "A --package value names no workspace package with a test-run test script.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Pass a workspace package name that has a test script, then run the command again.",
        },
      },
      repairAction: packageUnknownRepair,
      independentObservable:
        "The named package is missing from the workspace package scan.",
    }),
    station(repositoryCauses, {
      ...readOnlyStation,
      commandIdentity: identity,
      causeCode: "DOMAIN_FLAKY_TESTS_FILE_UNREADABLE",
      trigger: `${flakyTestsFile} is not JSON, an entry lacks its package, file, name or reason, or the file is a symlink or lies outside the checkout.`,
      guidance: {
        next: {
          kind: "instruction",
          text: `Restore ${flakyTestsFile}, then run the command again.`,
        },
      },
      repairAction: fileUnreadableRepair,
      independentObservable: `Parsing ${flakyTestsFile} threw.`,
    }),
  ] as const;
}

function detectionFailure(
  detection: Exclude<Detection, { readonly kind: "detected" }>,
) {
  const facts = (message: string) =>
    ({ message, data: null, effects: noEffects }) as const;
  if (detection.kind === "run-failed")
    return {
      causeCode: "DOMAIN_FLAKY_TESTS_RUN_FAILED",
      facts: facts(
        `The flaky-test rerun failed for ${detection.detail}. Repair: ${runFailedRepair}`,
      ),
    } as const;
  if (detection.kind === "scope-missing")
    return {
      causeCode: "DOMAIN_FLAKY_TESTS_SCOPE_MISSING",
      facts: facts(
        `Nothing was rerun: name the packages. Repair: ${scopeMissingRepair}`,
      ),
    } as const;
  if (detection.kind === "unknown-package")
    return {
      causeCode: "DOMAIN_FLAKY_TESTS_PACKAGE_UNKNOWN",
      facts: facts(
        `No workspace package with a test-run test script is named ${detection.names.join(", ")}. Repair: ${packageUnknownRepair}`,
      ),
    } as const;
  return {
    causeCode: "DOMAIN_FLAKY_TESTS_FILE_UNREADABLE",
    facts: facts(detection.detail),
  } as const;
}

export function flakyTestsReport(
  detection: Extract<Detection, { readonly kind: "detected" }>,
) {
  return {
    root: detection.root,
    reruns: rerunCount,
    packages: detection.packages.map((rerun) => ({
      package: rerun.package,
      folder: rerun.folder,
      seed: rerun.seed,
      tests: rerun.observed.length,
    })),
    newFlaky: detection.change.fresh.map((test) => ({ ...test })),
    stillFlaky: detection.change.stillFlaky.map((test) => ({ ...test })),
    healed: detection.change.healed.map((test) => ({ ...test })),
    alwaysFailing: detection.failing.map((test) => ({ ...test })),
  };
}

type Detected = Extract<Detection, { readonly kind: "detected" }>;

export async function detectOrRefuse<Refusal>(
  programs: ProgramsCapability,
  parsePath: PathParser,
  input: DetectionInput,
  refuse: (failure: ReturnType<typeof detectionFailure>) => Refusal,
): Promise<
  | { readonly ok: true; readonly detection: Detected }
  | { readonly ok: false; readonly refusal: Refusal }
> {
  const detection = await detectFlakyTests(programs, parsePath, input);
  return detection.kind === "detected"
    ? { ok: true, detection }
    : { ok: false, refusal: refuse(detectionFailure(detection)) };
}
