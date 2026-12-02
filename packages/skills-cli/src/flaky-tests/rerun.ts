import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import type { ProgramsCapability } from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import type { FlakyTest } from "@repo/known-flaky";
import { junitTestRuns, readFlakyTests } from "@repo/known-flaky";
import type { PathParser } from "../shared/programs.ts";
import { checkoutRoot } from "../shared/programs.ts";
import { workspaceGlobs } from "../bundles/rules.ts";
import type { ObservedTest, Ratchet, TestKey } from "./rules.ts";
import { alwaysFailing, disagreeing, observedTests, ratchet } from "./rules.ts";

export const rerunCount = 3;

const testRunScript = /^test-run(?: (.*))?$/;
const seedPattern = /--seed=(\d+)/;
const rerunMilliseconds = 900_000;
const outputLimitBytes = 4_194_304;
const shutdownMilliseconds = 5_000;

type TestedPackage = {
  readonly name: string;
  readonly folder: string;
  readonly testArgs: readonly string[];
};

export type PackageRerun = {
  readonly package: string;
  readonly folder: string;
  readonly seed: string | null;
  readonly observed: readonly ObservedTest[];
};

export type Detection =
  | {
      readonly kind: "detected";
      readonly root: string;
      readonly packages: readonly PackageRerun[];
      readonly flaky: readonly TestKey[];
      readonly failing: readonly TestKey[];
      readonly change: Ratchet;
      readonly recorded: readonly FlakyTest[];
    }
  | { readonly kind: "run-failed"; readonly detail: string }
  | { readonly kind: "scope-missing" }
  | { readonly kind: "unknown-package"; readonly names: readonly string[] }
  | { readonly kind: "file-unreadable"; readonly detail: string };

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Reflect.get(value, key)
    : undefined;
}

function testedPackageIn(folder: string): TestedPackage | undefined {
  const manifest: unknown = JSON.parse(
    readFileSync(join(folder, "package.json"), "utf8"),
  );
  const name = field(manifest, "name");
  const script = field(field(manifest, "scripts"), "test");
  const match =
    typeof script === "string" ? testRunScript.exec(script) : undefined;
  if (typeof name !== "string" || match === undefined || match === null)
    return undefined;
  const testArgs = (match[1] ?? "").split(" ").filter((arg) => arg !== "");
  return { name, folder, testArgs };
}

function testedPackages(root: string): TestedPackage[] {
  return workspaceGlobs
    .flatMap((pattern) => [
      ...new Bun.Glob(`${pattern}/package.json`).scanSync({ cwd: root }),
    ])
    .map((manifest) => join(root, manifest, ".."))
    .flatMap((folder) => {
      const tested = testedPackageIn(folder);
      return tested === undefined ? [] : [tested];
    })
    .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

async function rerunPackage(
  programs: ProgramsCapability,
  parsePath: PathParser,
  tested: TestedPackage,
  scratch: string,
): Promise<
  | { readonly kind: "ran"; readonly rerun: PackageRerun }
  | { readonly kind: "failed"; readonly detail: string }
> {
  const env = Bun.which("env");
  if (env === null)
    return { kind: "failed", detail: "the env program is not on PATH" };
  const runFolder = realpathSync.native(
    mkdtempSync(join(scratch, "test-run-")),
  );
  const reportFolder = join(scratch, "reports");
  mkdirSync(reportFolder, { recursive: true });
  const report = join(reportFolder, `${tested.name.replace(/\W/g, "-")}.xml`);
  const result = await programs.inspect({
    executable: parsePath(env),
    args: [
      `TMPDIR=${runFolder}`,
      `TMP=${runFolder}`,
      `TEMP=${runFolder}`,
      `STATE_TEST_DIR=${runFolder}`,
      `TEST_RUN_FOLDER=${runFolder}`,
      `TEST_RUN_PID=${String(process.pid)}`,
      process.execPath,
      `--cwd=${tested.folder}`,
      "test",
      ...tested.testArgs,
      `--rerun-each=${String(rerunCount)}`,
      "--randomize",
      "--reporter=junit",
      `--reporter-outfile=${report}`,
    ],
    timeoutMilliseconds: rerunMilliseconds,
    outputLimitBytes,
    shutdownMilliseconds,
  });
  rmSync(runFolder, { recursive: true, force: true });
  if (programDetails(result)?.timedOut === true)
    return {
      kind: "failed",
      detail: `${tested.name}: bun test timed out after ${String(rerunMilliseconds)} ms`,
    };
  if (!existsSync(report))
    return {
      kind: "failed",
      detail: `${tested.name}: bun test exited ${String(result.exitCode)} without a JUnit report${result.stderr.trim() === "" ? "" : `: ${result.stderr.trim().slice(-2_000)}`}`,
    };
  return {
    kind: "ran",
    rerun: {
      package: tested.name,
      folder: tested.folder,
      seed: seedPattern.exec(`${result.stdout}\n${result.stderr}`)?.[1] ?? null,
      observed: observedTests(
        tested.name,
        junitTestRuns(readFileSync(report, "utf8")),
      ),
    },
  };
}

export type DetectionInput = {
  readonly "--root"?: string | undefined;
  readonly "--package"?: readonly string[] | undefined;
  readonly "--all"?: boolean | undefined;
};

export async function detectFlakyTests(
  programs: ProgramsCapability,
  parsePath: PathParser,
  input: DetectionInput,
): Promise<Detection> {
  const root = resolve(input["--root"] ?? checkoutRoot);
  const only = input["--package"] ?? [];
  if (input["--all"] !== true && only.length === 0)
    return { kind: "scope-missing" };
  let recorded: FlakyTest[];
  try {
    recorded = readFlakyTests(root);
  } catch (error) {
    return {
      kind: "file-unreadable",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
  const every = testedPackages(root);
  const unknown = only.filter(
    (name) => !every.some((tested) => tested.name === name),
  );
  if (unknown.length > 0) return { kind: "unknown-package", names: unknown };
  const chosen =
    only.length === 0
      ? every
      : every.filter((tested) => only.includes(tested.name));
  const scratch = mkdtempSync(join(tmpdir(), "flaky-tests-"));
  const packages: PackageRerun[] = [];
  try {
    for (const tested of chosen) {
      const ran = await rerunPackage(programs, parsePath, tested, scratch);
      if (ran.kind === "failed")
        return { kind: "run-failed", detail: ran.detail };
      packages.push({ ...ran.rerun, folder: relative(root, tested.folder) });
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const observed = packages.flatMap((rerun) => rerun.observed);
  const flaky = disagreeing(observed);
  return {
    kind: "detected",
    root,
    packages,
    flaky,
    failing: alwaysFailing(observed),
    change: ratchet(
      recorded,
      flaky,
      chosen.map((tested) => tested.name),
    ),
    recorded,
  };
}
