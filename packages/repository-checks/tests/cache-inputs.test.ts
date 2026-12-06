import { afterAll, describe, expect, test } from "bun:test";
import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  copyForSuite,
  dryRun,
  jsonObject,
  repositoryCopy,
  rewriteJson,
  summarizedRun,
  type TaskRows,
} from "./support/repository-copy.ts";
import {
  agentEvalsTest,
  bundledPackageTasks,
  cvTailor,
  everyCommandTask,
  googleContacts,
  helloWorld,
  passThroughVariables,
  reground,
  repositoryChecksTest,
  skillsCliTest,
  useRecordsDependents,
} from "./support/task-ids.ts";

type InputChange =
  | { readonly file: string }
  | { readonly env: Readonly<Record<string, string>> };

type InputRow = {
  readonly input: string;
  readonly change: InputChange;
  readonly invalidates: readonly string[];
};

const everyTask: readonly string[] = ["build", "test"];
const cvTailorSource = "skills/productivity/cv-tailor/src/main.ts";
const cvTailorStateVariable = "CV_TAILOR_STATE_DIR";

function flipped(variable: string, value: string): string {
  return process.env[variable] === value ? `not-${value}` : value;
}

const globalInputs: readonly InputRow[] = [
  { input: "bunfig.toml", change: { file: "bunfig.toml" } },
  { input: "bun.lock", change: { file: "bun.lock" } },
  { input: "tsconfig.json", change: { file: "tsconfig.json" } },
  { input: "tsconfig.base.json", change: { file: "tsconfig.base.json" } },
  { input: "globalEnv CI", change: { env: { CI: flipped("CI", "true") } } },
  {
    input: "globalEnv NODE_ENV",
    change: { env: { NODE_ENV: flipped("NODE_ENV", "production") } },
  },
].map((row) => ({ ...row, invalidates: everyCommandTask }));

const sharedPackageInputs: readonly InputRow[] = [
  {
    input: "@repo/bundler source",
    change: { file: "packages/bundler/src/bundle.ts" },
    invalidates: [...bundledPackageTasks, repositoryChecksTest, skillsCliTest],
  },
  {
    input: "@repo/test-support source",
    change: { file: "packages/test-support/src/repository-root.ts" },
    invalidates: everyCommandTask,
  },
  {
    input: "@repo/test-support test-folder helper",
    change: { file: "packages/test-support/tests/support/test-folder.ts" },
    invalidates: everyCommandTask,
  },
  {
    input: "@repo/use-records source",
    change: { file: "packages/use-records/src/index.ts" },
    invalidates: useRecordsDependents,
  },
  {
    input: "@repo/agent-evals source",
    change: { file: "packages/agent-evals/src/main.ts" },
    invalidates: [agentEvalsTest],
  },
  {
    input: "@repo/skills-cli source",
    change: { file: "packages/skills-cli/src/cli.ts" },
    invalidates: [skillsCliTest],
  },
  {
    input: "@repo/skills-cli tests",
    change: { file: "packages/skills-cli/tests/cli.test.ts" },
    invalidates: [skillsCliTest],
  },
  {
    input: "@repo/hello-world source",
    change: { file: "skills/engineering/hello-world/src/main.ts" },
    invalidates: [
      helloWorld.build,
      helloWorld.test,
      repositoryChecksTest,
      skillsCliTest,
    ],
  },
  {
    input: "@repo/hello-world tests",
    change: {
      file: "skills/engineering/hello-world/tests/hello-world.test.ts",
    },
    invalidates: [helloWorld.test],
  },
];

const packageInputs: readonly InputRow[] = [
  {
    input: "cv-tailor source",
    change: { file: cvTailorSource },
    invalidates: [cvTailor.build, cvTailor.test],
  },
  {
    input: "cv-tailor tests",
    change: {
      file: "skills/productivity/cv-tailor/tests/cv-tailor-text.test.ts",
    },
    invalidates: [cvTailor.test],
  },
  {
    input: "cv-tailor fixtures",
    change: { file: "skills/productivity/cv-tailor/tests/fixtures/cv.md" },
    invalidates: [cvTailor.test],
  },
  {
    input: `cv-tailor hashed env ${cvTailorStateVariable}`,
    change: {
      env: {
        [cvTailorStateVariable]: flipped(
          cvTailorStateVariable,
          "/cv-tailor-state",
        ),
      },
    },
    invalidates: [cvTailor.test],
  },
  {
    input: "google-contacts source",
    change: { file: "skills/in-progress/google-contacts/src/main.ts" },
    invalidates: [googleContacts.build, googleContacts.test],
  },
  {
    input: "$TURBO_ROOT$ verify scenarios",
    change: { file: "verify/scenarios/cv-tailor.json" },
    invalidates: [googleContacts.test],
  },
  {
    input: "coordinator-reground source",
    change: { file: "hooks/coordinator/reground/src/main.ts" },
    invalidates: [reground.build, reground.test],
  },
  {
    input: "$TURBO_ROOT$ hooks.json",
    change: { file: "hooks.json" },
    invalidates: [reground.test],
  },
  {
    input: "$TURBO_ROOT$ hooks/claude/hooks.json",
    change: { file: "hooks/claude/hooks.json" },
    invalidates: [reground.test],
  },
  {
    input: "$TURBO_ROOT$ .claude-plugin/plugin.json",
    change: { file: ".claude-plugin/plugin.json" },
    invalidates: [reground.test, repositoryChecksTest, skillsCliTest],
  },
  {
    input: "$TURBO_ROOT$ README.md",
    change: { file: "README.md" },
    invalidates: [skillsCliTest],
  },
  {
    input: "$TURBO_ROOT$ plugin.json",
    change: { file: "plugin.json" },
    invalidates: [skillsCliTest],
  },
  {
    input: "$TURBO_ROOT$ prose-only skill SKILL.md",
    change: { file: "skills/engineering/xdg/SKILL.md" },
    invalidates: [repositoryChecksTest, skillsCliTest],
  },
  {
    input: "$TURBO_ROOT$ .changeset",
    change: { file: ".changeset/README.md" },
    invalidates: [repositoryChecksTest],
  },
  {
    input: "$TURBO_ROOT$ .agents",
    change: { file: ".agents/skills/verify-cli/SKILL.md" },
    invalidates: [repositoryChecksTest],
  },
  {
    input: "$TURBO_ROOT$ turbo.json, whose task descriptions a check reads",
    change: { file: "turbo.json" },
    invalidates: [repositoryChecksTest],
  },
  {
    input: "$TURBO_ROOT$ AGENTS.md",
    change: { file: "AGENTS.md" },
    invalidates: [repositoryChecksTest],
  },
  {
    input: "$TURBO_ROOT$ scripts/stop-gate.sh, which a stop-gate test runs",
    change: { file: "scripts/stop-gate.sh" },
    invalidates: [repositoryChecksTest, skillsCliTest],
  },
  {
    input: "$TURBO_ROOT$ eslint.config.mjs, the scripts-are-glue rule",
    change: { file: "eslint.config.mjs" },
    invalidates: [repositoryChecksTest],
  },
  {
    input: "$TURBO_ROOT$ evals/**, which eval-pack.test.ts verifies",
    change: {
      file: "evals/skill-rules/bun-design--decide.isolate-env-and-entry--not-reached/case.ts",
    },
    invalidates: [repositoryChecksTest],
  },
  {
    input: "repository-checks tests",
    change: { file: "packages/repository-checks/tests/git-fixture.test.ts" },
    invalidates: [repositoryChecksTest],
  },
];

function withChange<T>(root: string, change: InputChange, run: () => T): T {
  if (!("file" in change)) return run();
  const file = join(root, change.file);
  const before = readFileSync(file, "utf8");
  appendFileSync(file, "\n");
  try {
    return run();
  } finally {
    writeFileSync(file, before);
  }
}

function changeEnvironment(change: InputChange): Record<string, string> {
  return "env" in change ? { ...change.env } : {};
}

function invalidationProblems(
  input: string,
  invalidates: readonly string[],
  before: TaskRows,
  after: TaskRows,
): string[] {
  return [...before.values()]
    .filter((task) => !task.noOp)
    .flatMap((task) => {
      const changed = after.get(task.taskId)?.hash !== task.hash;
      const expected = invalidates.includes(task.taskId);
      if (expected && !changed)
        return [
          `${input}: ${task.taskId} kept hash ${task.hash}${after.get(task.taskId)?.cacheStatus === "HIT" ? " and replays a stale cached result" : ""}`,
        ];
      if (!expected && changed)
        return [`${input}: ${task.taskId} changed hash but does not read it`];
      return [];
    });
}

function rowProblems(
  root: string,
  row: InputRow,
  args: readonly string[],
): string[] {
  const before = dryRun(root, args);
  const after = withChange(root, row.change, () =>
    dryRun(root, args, changeEnvironment(row.change)),
  );
  return invalidationProblems(row.input, row.invalidates, before, after);
}

describe("task hashes against the test's own input table", () => {
  const copyOf = copyForSuite("cache-inputs-");

  test("the copy's task graph has exactly the tasks the table names", () => {
    const tasks = dryRun(copyOf().root, everyTask);
    expect(
      [...tasks.values()]
        .filter((task) => !task.noOp)
        .map((task) => task.taskId)
        .toSorted(),
    ).toEqual([...everyCommandTask].toSorted());
  });

  test.each(globalInputs.map((row) => [row.input, row] as const))(
    "global input %s changes every task hash",
    (_input, row) => {
      expect(rowProblems(copyOf().root, row, everyTask)).toEqual([]);
    },
  );

  test.each(sharedPackageInputs.map((row) => [row.input, row] as const))(
    "shared package input %s changes that package's tasks and its dependents' and no other",
    (_input, row) => {
      expect(rowProblems(copyOf().root, row, everyTask)).toEqual([]);
    },
  );

  test.each(packageInputs.map((row) => [row.input, row] as const))(
    "package input %s changes its readers and dependents and no other task",
    (_input, row) => {
      expect(rowProblems(copyOf().root, row, everyTask)).toEqual([]);
    },
  );
});

describe("task hashes for generated environment values", () => {
  const copyOf = copyForSuite("cache-env-");

  test("generated values of every pass-through variable change no task hash", () => {
    const before = dryRun(copyOf().root, everyTask);
    const problems = passThroughVariables.flatMap((name) =>
      [1, 2, 3].flatMap((sample) => {
        const value = `/pass-through-${sample}-${crypto.randomUUID()}`;
        return invalidationProblems(
          `pass-through ${name}=${value}`,
          [],
          before,
          dryRun(copyOf().root, everyTask, { [name]: value }),
        );
      }),
    );
    expect(problems).toEqual([]);
  });

  test("PATH is hashed only for the tests that resolve external tools from it", () => {
    const value = `${process.env.PATH ?? ""}:/tool-folder-${crypto.randomUUID()}`;
    expect(
      invalidationProblems(
        `PATH=${value}`,
        [cvTailor.test, googleContacts.test],
        dryRun(copyOf().root, everyTask),
        dryRun(copyOf().root, everyTask, { PATH: value }),
      ),
    ).toEqual([]);
  });

  test("generated values of a hashed variable give cv-tailor's test a distinct hash each", () => {
    const values = [1, 2, 3, 4].map(
      (sample) => `/cv-tailor-${sample}-${crypto.randomUUID()}`,
    );
    const hashes = values.map(
      (value) =>
        dryRun(copyOf().root, everyTask, {
          [cvTailorStateVariable]: value,
        }).get(cvTailor.test)?.hash,
    );
    expect(new Set(hashes).size).toBe(values.length);
  });
});

type FaultyConfig = {
  readonly name: string;
  readonly configFile: string;
  readonly removeInput: (
    config: Record<string, unknown>,
  ) => Record<string, unknown>;
  readonly stubbedScript: {
    readonly manifest: string;
    readonly script: string;
  };
  readonly task: string;
  readonly row: InputRow;
};

function taskConfig(
  config: Record<string, unknown>,
  task: string,
  replace: (definition: Record<string, unknown>) => Record<string, unknown>,
): Record<string, unknown> {
  const tasks = jsonObject(config.tasks);
  return {
    ...config,
    tasks: {
      ...tasks,
      [task]: replace(jsonObject(tasks[task])),
    },
  };
}

const faultyConfigs: readonly FaultyConfig[] = [
  {
    name: "package source",
    configFile: "turbo.json",
    removeInput: (config) =>
      taskConfig(config, "build", (build) => ({
        ...build,
        inputs: ["$TURBO_DEFAULT$", "!tests/**", "!src/**"],
      })),
    stubbedScript: {
      manifest: "skills/productivity/cv-tailor/package.json",
      script: "build",
    },
    task: cvTailor.build,
    row: {
      input: "cv-tailor source",
      change: { file: cvTailorSource },
      invalidates: [cvTailor.build],
    },
  },
  {
    name: "$TURBO_ROOT$ file",
    configFile: "hooks/coordinator/reground/turbo.json",
    removeInput: (config) =>
      taskConfig(config, "test", (definition) => ({
        ...definition,
        inputs: [
          "$TURBO_EXTENDS$",
          "$TURBO_ROOT$/hooks/claude/hooks.json",
          "$TURBO_ROOT$/.claude-plugin/plugin.json",
        ],
      })),
    stubbedScript: {
      manifest: "hooks/coordinator/reground/package.json",
      script: "test",
    },
    task: reground.test,
    row: {
      input: "$TURBO_ROOT$ hooks.json",
      change: { file: "hooks.json" },
      invalidates: [reground.test],
    },
  },
  {
    name: "hashed env variable",
    configFile: "skills/productivity/cv-tailor/turbo.json",
    removeInput: (config) =>
      taskConfig(config, "test", (definition) =>
        Object.fromEntries(
          Object.entries(definition).filter(([key]) => key !== "env"),
        ),
      ),
    stubbedScript: {
      manifest: "skills/productivity/cv-tailor/package.json",
      script: "test",
    },
    task: cvTailor.test,
    row: {
      input: `cv-tailor hashed env ${cvTailorStateVariable}`,
      change: {
        env: {
          [cvTailorStateVariable]: flipped(
            cvTailorStateVariable,
            "/cv-tailor-state",
          ),
        },
      },
      invalidates: [cvTailor.test],
    },
  },
];

function stubScript(root: string, manifest: string, script: string): void {
  rewriteJson(root, manifest, (value) => ({
    ...value,
    scripts: {
      ...jsonObject(value.scripts),
      [script]: "true",
    },
  }));
}

describe("a turbo.json with one input removed fails the input table", () => {
  const copies: string[] = [];
  afterAll(() => {
    for (const folder of copies)
      rmSync(folder, { recursive: true, force: true });
  });

  test.each(faultyConfigs.map((fault) => [fault.name, fault] as const))(
    "removing the %s input, warming the cache and changing that input is refused",
    (_name, fault) => {
      const copy = repositoryCopy("faulty-inputs-");
      copies.push(copy.folder);
      rewriteJson(copy.root, fault.configFile, fault.removeInput);
      stubScript(
        copy.root,
        fault.stubbedScript.manifest,
        fault.stubbedScript.script,
      );
      const [packageName = "", taskName = ""] = fault.task.split("#");
      const args = [taskName, `--filter=${packageName}`, "--only"];
      const warm = summarizedRun(copy.root, args);
      expect(warm.tasks.get(fault.task)?.cacheStatus).toBe("MISS");
      expect(rowProblems(copy.root, fault.row, args)).toEqual([
        `${fault.row.input}: ${fault.task} kept hash ${warm.tasks.get(fault.task)?.hash} and replays a stale cached result`,
      ]);
    },
  );
});
