import { expect } from "bun:test";
import { join } from "node:path";
import {
  baseEnv,
  envelopeOf,
  recordsIn,
  runCli,
} from "@repo/use-records/testing";
import { commitFile, inHarness, initRepo } from "./git-harness.ts";

const cli = join(import.meta.dir, "..", "dist", "cli.mjs");

export function inTrial<T>(
  run: (harness: {
    readonly state: string;
    readonly repo: string;
    readonly records: string;
    readonly noneRecords: string;
  }) => T,
): T {
  return inHarness(
    (harness) =>
      run({ ...harness, noneRecords: join(harness.state, "none", "records") }),
    "skills-rt-64-",
  );
}

export function runReport(
  state: string,
  cwd: string,
  args: readonly string[],
): { readonly exitCode: number | null; readonly envelope: unknown } {
  const ran = runCli(cli, ["report", "add", ...args, "--json"], {
    cwd,
    env: { ...baseEnv(state), GIT_CONFIG_NOSYSTEM: "1" },
  });
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

export function singleRecord(
  folder: string,
): Readonly<Record<string, unknown>> {
  const [stored, ...rest] = recordsIn(folder);
  expect(rest).toEqual([]);
  if (
    stored === undefined ||
    typeof stored.body !== "object" ||
    stored.body === null
  )
    throw new Error(`Expected one stored record in ${folder}.`);
  return Object.fromEntries(Object.entries(stored.body));
}

export function buildBugHistory(
  repo: string,
  home: string,
): {
  readonly commitA: string;
  readonly commitB: string;
  readonly commitC: string;
} {
  initRepo(repo, home);
  const commitA = commitFile(
    repo,
    home,
    "src/app.ts",
    "const ok = 1;\nconst bug = true;\nconst tail = 3;\n",
    "commit A introduces bug",
  );
  const commitB = commitFile(
    repo,
    home,
    "src/other.ts",
    "export const unrelated = 1;\n",
    "commit B unrelated build",
  );
  const commitC = commitFile(
    repo,
    home,
    "src/app.ts",
    "const ok = 1;\nconst bug = false;\nconst tail = 3;\n",
    "commit C fixes bug",
  );
  return { commitA, commitB, commitC };
}

export const baseFixArgs: readonly string[] = [
  "--kind",
  "finding",
  "--source",
  "fix",
  "--priority",
  "P1",
  "--rule",
  "decide.own-data",
  "--gap",
  "not-reached",
  "--why",
  "Missed shared state guard.",
  "--finding",
  "https://github.com/example/widgets/pull/1#discussion_r1",
  "--expected",
  "Each run owns its state.",
  "--actual",
  "Runs shared mutable state.",
];

export const baseReviewFindingArgs: readonly string[] = [
  "--kind",
  "finding",
  "--source",
  "review",
  "--priority",
  "P0",
  "--rule",
  "decide.own-data",
  "--gap",
  "not-reached",
  "--why",
  "Bug introduced earlier.",
  "--file",
  "src/app.ts",
  "--line",
  "2",
];
