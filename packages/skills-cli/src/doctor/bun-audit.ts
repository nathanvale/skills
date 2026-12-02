import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import {
  dependencyAdvisoryFindings,
  readAuditReport,
  readWhyTrees,
  severePackages,
} from "./dependency-advisory.ts";
import type {
  DependencyAdvisoryFinding,
  ProgramOutput,
  WhyTree,
} from "./dependency-advisory.ts";

export type BunRun = (args: readonly string[]) => Promise<ProgramOutput>;

export type DependencyAdvisoryReport = {
  readonly root: string;
  readonly findings: readonly DependencyAdvisoryFinding[];
};

const BUN_TIMEOUT_MILLISECONDS = 60_000;
const BUN_OUTPUT_LIMIT_BYTES = 4 * 1024 * 1024;
const BUN_SHUTDOWN_MILLISECONDS = 1_000;

export function bunRunner(
  programs: ProgramsCapability,
  bun: ParsedPath,
): BunRun {
  return (args) =>
    programs.inspect({
      executable: bun,
      args,
      timeoutMilliseconds: BUN_TIMEOUT_MILLISECONDS,
      outputLimitBytes: BUN_OUTPUT_LIMIT_BYTES,
      shutdownMilliseconds: BUN_SHUTDOWN_MILLISECONDS,
    });
}

function failedOutput(error: unknown): ProgramOutput {
  return {
    stdout: "",
    stderr: error instanceof Error ? error.message : String(error),
    exitCode: null,
  };
}

export async function inspectDependencyAdvisories(
  runBun: BunRun,
  root: string,
): Promise<DependencyAdvisoryReport> {
  const cwd = `--cwd=${root}`;
  const audit = await runBun(["audit", cwd, "--json"]).catch(failedOutput);
  const report = readAuditReport(audit);
  const installed = Object.fromEntries(
    await Promise.all(
      severePackages(report).map(async (name) => {
        const why = await runBun(["why", cwd, name]).catch(failedOutput);
        const trees: readonly WhyTree[] = readWhyTrees(why.stdout);
        return [name, trees] as const;
      }),
    ),
  );
  return { root, findings: dependencyAdvisoryFindings(report, installed) };
}
