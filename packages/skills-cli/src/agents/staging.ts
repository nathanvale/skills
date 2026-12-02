import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import type { ProgramResult } from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import { runProgram } from "../shared/programs.ts";

const gitMilliseconds = 60_000;

export const stagingRequest = (
  git: ParsedPath,
  root: string,
  paths: readonly string[],
) => ({
  executable: git,
  args: ["-C", root, "add", "--", ...paths],
  timeoutMilliseconds: gitMilliseconds,
  outputLimitBytes: 65_536,
  shutdownMilliseconds: 2_000,
});

export async function stagingConfirmed(
  programs: ProgramsCapability,
  git: ParsedPath,
  root: string,
  paths: readonly string[],
  added: ProgramResult,
): Promise<boolean> {
  const details = programDetails(added);
  if (
    added.exitCode !== 0 ||
    !added.terminationConfirmed ||
    details === undefined ||
    details.timedOut
  )
    return false;
  const listed = await runProgram(
    programs,
    git,
    ["-C", root, "diff", "--cached", "--name-only", "--relative", "-z"],
    gitMilliseconds,
  );
  if (!listed.ok) return false;
  const staged = new Set(listed.stdout.split("\0"));
  return paths.every((path) => staged.has(path));
}
