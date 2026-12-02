import { readdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import js from "@eslint/js";
import { kernelLint } from "agent-cli-kernel/lint";
import kernelRules from "agent-cli-kernel/lint-rules";
import tseslint from "typescript-eslint";
import antiSlop from "./config/anti-slop-rules.mjs";
import payloadRules from "./config/payload-rules.mjs";
import platformRules from "./config/platform-rules.mjs";
import templateRules from "./config/template-rules.mjs";

const entrySourceFiles = new Set(["cli.ts", "commands.ts"]);

const noLooseSourceWithSubjects = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      looseSource:
        "Source file {{name}} sits loose in packages/skills-cli/src/ alongside subject folders. Repair: move it into a subject folder (src/<subject>/) or src/shared/; only cli.ts and commands.ts stay at the src/ root once subject folders exist.",
    },
  },
  create(context) {
    const file = context.filename;
    if (file === "<input>" || file === "<text>") return {};
    const folder = dirname(file);
    if (
      resolve(folder) !==
      resolve(import.meta.dirname, "packages/skills-cli/src")
    )
      return {};
    const name = basename(file);
    if (entrySourceFiles.has(name)) return {};
    const hasSubjectFolder = readdirSync(folder, { withFileTypes: true }).some(
      (entry) => entry.isDirectory() && !entry.name.startsWith("."),
    );
    if (!hasSubjectFolder) return {};
    return {
      Program(node) {
        context.report({
          node,
          messageId: "looseSource",
          data: { name },
        });
      },
    };
  },
};

const scriptsGlueDocs =
  "https://github.com/nathanvale/skills/blob/main/docs/lint/scripts-are-glue.md";
const scriptsGlueRepair =
  "Repair: move the logic into a skills CLI command (packages/skills-cli/src/commands.ts), whose refusal carries its own repair, and call that command from here.";
const scriptsGlueMaxLines = 20;
const logicNodes = [
  "IfStatement",
  "ConditionalExpression",
  "SwitchStatement",
  "TryStatement",
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ClassDeclaration",
  "ClassExpression",
];

function isProcessMember(node, property) {
  return (
    node.type === "MemberExpression" &&
    node.object.type === "Identifier" &&
    node.object.name === "process" &&
    !node.computed &&
    node.property.type === "Identifier" &&
    node.property.name === property
  );
}

const scriptsAreGlue = {
  meta: {
    type: "problem",
    schema: [],
    docs: {
      description:
        "scripts/ holds only thin glue that calls skills CLI commands: no exit codes, no throw, no logic, at most 20 lines.",
      url: scriptsGlueDocs,
    },
    messages: {
      exit: `scripts/ is glue and never sets an exit code (process.{{member}}). ${scriptsGlueRepair}`,
      throw: `scripts/ is glue and never throws. ${scriptsGlueRepair}`,
      logic: `scripts/ is glue and holds no logic ({{kind}}). ${scriptsGlueRepair}`,
      length: `scripts/ glue is at most ${String(scriptsGlueMaxLines)} lines; this file has {{lines}}. ${scriptsGlueRepair}`,
    },
  },
  create(context) {
    const logic = Object.fromEntries(
      logicNodes.map((kind) => [
        kind,
        (node) => context.report({ node, messageId: "logic", data: { kind } }),
      ]),
    );
    return {
      ...logic,
      Program(node) {
        const all = context.sourceCode.lines;
        const lines = all.at(-1) === "" ? all.length - 1 : all.length;
        if (lines > scriptsGlueMaxLines)
          context.report({
            node,
            messageId: "length",
            data: { lines: String(lines) },
          });
      },
      ThrowStatement(node) {
        context.report({ node, messageId: "throw" });
      },
      MemberExpression(node) {
        for (const member of ["exit", "exitCode"])
          if (isProcessMember(node, member))
            context.report({ node, messageId: "exit", data: { member } });
      },
    };
  },
};

const repository = {
  rules: {
    ...templateRules.rules,
    ...platformRules.rules,
    ...payloadRules.rules,
    ...kernelRules.rules,
    "no-loose-source-with-subjects": noLooseSourceWithSubjects,
    "scripts-are-glue": scriptsAreGlue,
  },
};

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "dist/**",
      "hooks/**/dist/**",
      "skills/**/dist/**",
      "coverage/**",
      ".fallow/**",
      ".worktrees/**",
    ],
  },
  { linterOptions: { noInlineConfig: true } },
  ...kernelLint({
    rootDir: import.meta.dirname,
    srcDir: "packages/skills-cli/src",
    testDirs: ["packages/skills-cli/tests", "packages/repository-checks/tests"],
    addons: [],
    plugin: repository,
  }),
  ...kernelLint({
    rootDir: import.meta.dirname,
    srcDir: "skills/engineering/hello-world/src",
    testDirs: ["skills/engineering/hello-world/tests"],
    addons: [],
    plugin: repository,
  }),
  ...kernelLint({
    rootDir: import.meta.dirname,
    srcDir: "skills/in-progress/google-contacts/src",
    testDirs: ["skills/in-progress/google-contacts/tests"],
    addons: [],
    plugin: repository,
  }),
  ...kernelLint({
    rootDir: import.meta.dirname,
    srcDir: "skills/productivity/cv-tailor/src",
    testDirs: ["skills/productivity/cv-tailor/tests"],
    addons: [],
    plugin: repository,
  }),
  ...kernelLint({
    rootDir: import.meta.dirname,
    srcDir: "hooks/coordinator/reground/src",
    testDirs: ["hooks/coordinator/reground/tests"],
    addons: [],
    plugin: repository,
  }),
  {
    files: [
      "scripts/**/*.ts",
      "packages/agent-evals/src/**/*.ts",
      "packages/agent-evals/tests/**/*.ts",
      "packages/bundler/src/**/*.ts",
      "packages/known-flaky/src/**/*.ts",
      "packages/test-support/src/**/*.ts",
      "packages/test-support/tests/**/*.ts",
    ],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommendedTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { repository },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "no-console": "error",
      "repository/no-locale-compare": "error",
      "repository/no-in-operator": "error",
    },
  },
  {
    files: ["**/*.{ts,mts,cts,mjs}"],
    plugins: { repository },
    rules: {
      "repository/no-comments": "error",
      "repository/no-host-path-literal": "error",
    },
  },
  {
    files: ["**/*.ts.txt"],
    languageOptions: { parser: tseslint.parser },
    plugins: { repository: repository },
    rules: { "repository/no-comments": "error" },
  },
  {
    files: ["hooks/coordinator/reground/src/main.ts"],
    rules: { "repository/no-domain-output": "off" },
  },
  {
    files: ["scripts/**/*.{ts,mts,cts,js,mjs,cjs}"],
    plugins: { repository },
    rules: { "repository/scripts-are-glue": "error" },
  },
  {
    files: ["packages/skills-cli/src/*.{ts,mts,cts,tsx,js,mjs,cjs,jsx}"],
    plugins: { repository },
    rules: {
      "repository/no-loose-source-with-subjects": "error",
    },
  },
  {
    files: ["**/tests/**/*.{ts,mts,cts}", "**/*.test.{ts,mts,cts}"],
    plugins: { repository },
    rules: {
      "repository/no-locale-compare": "error",
      "repository/no-in-operator": "error",
      "repository/require-to-throw-message": "error",
      "repository/tests-use-test-folder": "error",
      "repository/tests-no-sleep": "error",
    },
  },
  {
    files: ["**/*.{mts,cts,tsx,jsx}"],
    languageOptions: { parser: tseslint.parser },
  },
  {
    files: ["skills/**/*.ts"],
    languageOptions: { parser: tseslint.parser },
  },
  {
    files: ["**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}"],
    plugins: { "anti-slop": antiSlop },
    rules: {
      "anti-slop/no-chained-type-assertions": "error",
      "anti-slop/no-accumulating-spread": "error",
      "anti-slop/no-widen-then-assert": "error",
      "anti-slop/no-unknown-type-aliases": "error",
      "anti-slop/no-module-mocking": "error",
      "anti-slop/no-reduce-accumulator-copy": "error",
    },
  },
  {
    files: ["**/*.{ts,mts,cts}"],
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { args: "all", argsIgnorePattern: "^_" },
      ],
    },
  },
);
