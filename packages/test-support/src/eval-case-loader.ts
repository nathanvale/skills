import { runEvalCheck } from "./eval-check-runner.ts";

export async function importEvalCaseModule(caseFile: string): Promise<unknown> {
  const ran = await runEvalCheck({
    check: {
      name: "load-eval-case",
      command: [
        "bun",
        "-e",
        `import * as mod from ${JSON.stringify(caseFile)}; process.stdout.write(JSON.stringify({ evalCase: mod.evalCase }));`,
      ],
      timeoutMs: 10_000,
    },
    cwd: process.cwd(),
    env: {
      PATH: process.env.PATH,
      TMPDIR: process.env.TMPDIR,
      STATE_TEST_DIR: process.env.STATE_TEST_DIR,
    },
  });
  if (ran.kind !== "passed") {
    throw new Error(`Could not load ${caseFile} (${ran.kind}).`);
  }
  return JSON.parse(ran.stdout);
}
