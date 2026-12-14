import js from "@eslint/js";
import { kernelLint } from "agent-cli-kernel/lint";
import kernelRules from "agent-cli-kernel/lint-rules";
import tseslint from "typescript-eslint";
import antiSlop from "./config/anti-slop-rules.mjs";
import payloadRules from "./config/payload-rules.mjs";
import platformRules from "./config/platform-rules.mjs";
import repositoryRules from "./config/repository-rules.mjs";
import templateRules from "./config/template-rules.mjs";

const bunBuiltInReaders = [
  "yaml",
  "js-yaml",
  "smol-toml",
  "@iarna/toml",
  "toml",
  "jsonc-parser",
  "json5",
  "strip-json-comments",
];
const bunBuiltInReaderMessage =
  "Use Bun's built-in reader: Bun.YAML, Bun.TOML or Bun.JSONC.";

const repository = {
  rules: {
    ...templateRules.rules,
    ...platformRules.rules,
    ...payloadRules.rules,
    ...kernelRules.rules,
    ...repositoryRules.rules,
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
      "evals/skill-rules/**/starter/**",
      "evals/skill-rules/**/reference/**",
      "evals/skill-rules/**/mutant/**",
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
    srcDir: "skills/productivity/atuin-history/src",
    testDirs: ["skills/productivity/atuin-history/tests"],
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
    srcDir: "skills/productivity/product-naming/src",
    testDirs: ["skills/productivity/product-naming/tests"],
    addons: [],
    plugin: repository,
  }),
  ...kernelLint({
    rootDir: import.meta.dirname,
    srcDir: "skills/productivity/remctl-setup/src",
    testDirs: ["skills/productivity/remctl-setup/tests"],
    addons: [],
    plugin: repository,
  }),
  ...kernelLint({
    rootDir: import.meta.dirname,
    srcDir: "packages/use-records/src",
    testDirs: ["packages/use-records/tests"],
    addons: [],
    plugin: repository,
  }),
  ...[
    "skills/engineering/codebase-design",
    "skills/engineering/skills-retro",
    "skills/engineering/test-design",
    "skills/experimental/bun-design",
    "skills/experimental/node-design",
    "skills/experimental/typescript-design",
  ].flatMap((skill) =>
    kernelLint({
      rootDir: import.meta.dirname,
      srcDir: `${skill}/src`,
      testDirs: [`${skill}/tests`],
      addons: [],
      plugin: repository,
    }),
  ),
  {
    files: [
      "packages/use-records/src/**/*.ts",
      "skills/engineering/codebase-design/src/**/*.ts",
      "skills/engineering/skills-retro/src/**/*.ts",
      "skills/engineering/test-design/src/**/*.ts",
      "skills/experimental/bun-design/src/**/*.ts",
      "skills/experimental/node-design/src/**/*.ts",
      "skills/experimental/typescript-design/src/**/*.ts",
      "skills/productivity/atuin-history/src/**/*.ts",
      "skills/productivity/product-naming/src/**/*.ts",
      "skills/productivity/remctl-setup/src/**/*.ts",
    ],
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/explicit-module-boundary-types": "error",
    },
  },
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
      "evals/skill-rules/*/case.ts",
      "evals/skill-rules/*/sibling/case.ts",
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
    files: ["**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}"],
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: bunBuiltInReaders.map((name) => ({
            name,
            message: bunBuiltInReaderMessage,
          })),
          patterns: [
            {
              group: bunBuiltInReaders.map((name) => `${name}/*`),
              message: bunBuiltInReaderMessage,
            },
          ],
        },
      ],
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
