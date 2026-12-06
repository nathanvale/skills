import { runEvalCheck } from "./eval-check-runner.ts";

const evalCaseEnvelopeBytes = 4_096;

export async function importEvalCaseModule(
  caseFile: string,
  maxCaseBytes: number,
): Promise<unknown> {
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
    maxOutputBytes: maxCaseBytes + evalCaseEnvelopeBytes,
  });
  if (ran.kind !== "passed") {
    throw new Error(`Could not load ${caseFile} (${ran.kind}).`);
  }
  if (ran.stdoutTruncated) {
    throw new Error(
      `eval-case-too-large: EvalCase in ${caseFile} exceeds the ${String(maxCaseBytes)}-byte limit.`,
    );
  }
  return JSON.parse(ran.stdout);
}
