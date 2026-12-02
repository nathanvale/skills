import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { junitTestRuns } from "./junit-report.ts";

export { junitTestRuns } from "./junit-report.ts";
export type { TestCaseRun } from "./junit-report.ts";

export const flakyTestsFile = "recorded-hits/flaky-tests.json";

export type FlakyTest = {
  readonly package: string;
  readonly file: string;
  readonly name: string;
  readonly reason: string;
};

const reporterOutfileFlag = "--reporter-outfile=";
const labelReportName = "known-flaky-junit.xml";
const malformedRepair = `restore ${flakyTestsFile} from git, or rewrite it with skills tests flaky record --all.`;

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Reflect.get(value, key)
    : undefined;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function flakyTestOf(value: unknown, path: string): FlakyTest {
  const [name, file, owner, reason] = ["name", "file", "package", "reason"].map(
    (key) => field(value, key),
  );
  if (
    typeof name !== "string" ||
    typeof file !== "string" ||
    typeof owner !== "string" ||
    typeof reason !== "string"
  )
    throw new Error(
      `${path} holds an entry without string package, file, name and reason: ${JSON.stringify(value)}. Repair: ${malformedRepair}`,
    );
  return { package: owner, file, name, reason };
}

export function workspaceRootOf(start: string): string | undefined {
  let folder = resolve(start);
  for (;;) {
    const manifest = join(folder, "package.json");
    if (existsSync(manifest) && field(readJson(manifest), "workspaces"))
      return folder;
    const parent = dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
}

export function readFlakyTests(root: string): FlakyTest[] {
  const path = join(root, flakyTestsFile);
  if (!existsSync(path)) return [];
  let parsed: unknown;
  try {
    parsed = readJson(path);
  } catch (error) {
    throw new Error(
      `${path} is not JSON: ${error instanceof Error ? error.message : String(error)}. Repair: ${malformedRepair}`,
      { cause: error },
    );
  }
  const tests = field(parsed, "tests");
  if (!Array.isArray(tests))
    throw new Error(`${path} has no "tests" list. Repair: ${malformedRepair}`);
  return tests.map((entry: unknown) => flakyTestOf(entry, path));
}

export function knownFlakyReporterArgs(
  args: readonly string[],
  folder: string,
): { readonly args: readonly string[]; readonly report: string | undefined } {
  const outfile = args.findLast((arg) => arg.startsWith(reporterOutfileFlag));
  if (outfile !== undefined)
    return { args, report: outfile.slice(reporterOutfileFlag.length) };
  if (args.some((arg) => arg.startsWith("--reporter")))
    return { args, report: undefined };
  const report = join(folder, labelReportName);
  return {
    args: [...args, "--reporter=junit", `${reporterOutfileFlag}${report}`],
    report,
  };
}

export function knownFlakyLabels(
  cwd: string,
  report: string | undefined,
): string[] {
  const root = workspaceRootOf(cwd);
  if (report === undefined || root === undefined || !existsSync(report))
    return [];
  const owner = field(readJson(join(cwd, "package.json")), "name");
  let known: FlakyTest[];
  try {
    known = readFlakyTests(root).filter((test) => test.package === owner);
  } catch (error) {
    return [
      `Warning: known-flaky labels are off for this run. ${error instanceof Error ? error.message : String(error)}`,
    ];
  }
  const failed = junitTestRuns(readFileSync(report, "utf8")).filter(
    (run) => run.outcome === "failed",
  );
  return known
    .filter((test) =>
      failed.some((run) => run.file === test.file && run.name === test.name),
    )
    .map(
      (test) =>
        `Known-flaky test: ${test.file} > ${test.name} failed, and ${flakyTestsFile} lists it as known-flaky (reason: ${test.reason}). Do not chase this failure in your change. Repair: fix the test's root cause, then run skills tests flaky record --package ${test.package} to drop it from ${flakyTestsFile}.`,
    );
}
