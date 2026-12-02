import { describe, expect, test } from "bun:test";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  commitPaths,
  copyForSuite,
  dryRun,
  type RepositoryCopy,
} from "./support/repository-copy.ts";
import {
  cvTailor,
  everyTestTask,
  repositoryChecksTest,
  skillsCliTest,
} from "./support/task-ids.ts";

type AffectedScenario = {
  readonly change: string;
  readonly file: string;
  readonly filter: readonly string[];
  readonly selects: readonly string[];
};

const affectedScenarios: readonly AffectedScenario[] = [
  {
    change: "a cv-tailor test change",
    file: "skills/productivity/cv-tailor/tests/cv-tailor-text.test.ts",
    filter: [],
    selects: [cvTailor.test],
  },
  {
    change: "a cv-tailor source change, which skills-cli's bundle check reads",
    file: "skills/productivity/cv-tailor/src/main.ts",
    filter: [],
    selects: [cvTailor.test, skillsCliTest],
  },
  {
    change: "a prose-only SKILL.md change",
    file: "skills/engineering/xdg/SKILL.md",
    filter: [],
    selects: [repositoryChecksTest, skillsCliTest],
  },
  {
    change: "a google-contacts change filtered to cv-tailor",
    file: "skills/in-progress/google-contacts/src/main.ts",
    filter: ["--filter=@repo/cv-tailor"],
    selects: [],
  },
  {
    change: "a @repo/test-support source change",
    file: "packages/test-support/src/repository-root.ts",
    filter: [],
    selects: everyTestTask,
  },
];

function selectedTestTasks(
  copy: RepositoryCopy,
  scenario: AffectedScenario,
): string[] {
  const file = join(copy.root, scenario.file);
  const before = readFileSync(file, "utf8");
  appendFileSync(file, "\n");
  commitPaths(copy.root, `change ${scenario.file}`, [scenario.file]);
  try {
    return [
      ...dryRun(copy.root, ["test", "--affected", ...scenario.filter], {
        TURBO_SCM_BASE: copy.baseline,
      }).values(),
    ]
      .filter((task) => !task.noOp && task.taskId.endsWith("#test"))
      .map((task) => task.taskId)
      .toSorted();
  } finally {
    writeFileSync(file, before);
    commitPaths(copy.root, `restore ${scenario.file}`, [scenario.file]);
  }
}

describe("--affected from a committed baseline", () => {
  const copyOf = copyForSuite("affected-selection-");

  test("no change since the baseline selects no test task with a command", () => {
    expect(
      [
        ...dryRun(copyOf().root, ["test", "--affected"], {
          TURBO_SCM_BASE: copyOf().baseline,
        }).values(),
      ].filter((task) => !task.noOp),
    ).toEqual([]);
  });

  test.each(affectedScenarios.map((scenario) => [scenario.change, scenario]))(
    "%s selects exactly the test tasks the table names, ignoring the root's no-op skills#test",
    (_change, scenario) => {
      expect(selectedTestTasks(copyOf(), scenario)).toEqual(
        [...scenario.selects].toSorted(),
      );
    },
  );
});
