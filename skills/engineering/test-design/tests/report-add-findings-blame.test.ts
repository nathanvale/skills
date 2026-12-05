import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  baseFixArgs,
  inTrial,
  runReport,
  singleRecord,
} from "./findings-harness.ts";
import { commitFile, initRepo } from "./git-harness.ts";

setDefaultTimeout(60_000);

describe("report add fix finding generated blame histories", () => {
  test("generated random linear histories blame the exact commit that last wrote the fixed lines across hunks including -- lines", () => {
    let seed = 202612051;
    const nextInt = (max: number): number => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed % max;
    };

    for (let trial = 0; trial < 8; trial += 1) {
      inTrial(({ state, repo, records }) => {
        initRepo(repo, state);
        const lineCount = 8;
        const lines = Array.from({ length: lineCount }, (_unused, index) =>
          index % 2 === 0
            ? `-- line-${String(index + 1)}-v0`
            : `line-${String(index + 1)}-v0`,
        );
        const initialSha = commitFile(
          repo,
          state,
          "src/target.ts",
          `${lines.join("\n")}\n`,
          "initial",
        );
        const lastWriter: { sha: string; step: number }[] = Array.from(
          { length: lineCount },
          () => ({ sha: initialSha, step: 0 }),
        );

        const edits = 4 + nextInt(6);
        for (let step = 1; step <= edits; step += 1) {
          const lineIndex = nextInt(lineCount);
          const prefix = lineIndex % 2 === 0 ? "-- " : "";
          lines[lineIndex] =
            `${prefix}line-${String(lineIndex + 1)}-v${String(step)}`;
          const sha = commitFile(
            repo,
            state,
            "src/target.ts",
            `${lines.join("\n")}\n`,
            `edit-${String(step)}`,
          );
          lastWriter[lineIndex] = { sha, step };
        }

        const firstFixed = nextInt(3) * 2;
        const secondFixed =
          firstFixed + 2 + nextInt(lineCount - firstFixed - 2);
        const firstWriter = lastWriter[firstFixed];
        const secondWriter = lastWriter[secondFixed];
        if (firstWriter === undefined || secondWriter === undefined)
          throw new Error("Missing writer entry in property test.");
        const expectedIntroducer =
          secondWriter.step >= firstWriter.step
            ? secondWriter.sha
            : firstWriter.sha;
        lines[firstFixed] = `-- line-${String(firstFixed + 1)}-fixed`;
        lines[secondFixed] = `line-${String(secondFixed + 1)}-fixed`;
        const fixSha = commitFile(
          repo,
          state,
          "src/target.ts",
          `${lines.join("\n")}\n`,
          "fix-commit",
        );

        const ran = runReport(state, repo, baseFixArgs);
        expect(ran.exitCode).toBe(0);
        const stored = singleRecord(records);
        expect(stored).toMatchObject({
          file: "src/target.ts",
          line: firstFixed + 1,
          fixedIn: fixSha,
          introducedBy: expectedIntroducer,
        });
        expect(stored["introducedBy"]).not.toBe(fixSha);
      });
    }
  });
});
