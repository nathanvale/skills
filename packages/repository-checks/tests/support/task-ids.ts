export const reground = {
  build: "@repo/coordinator-reground#build",
  test: "@repo/coordinator-reground#test",
} as const;
const atuinHistory = {
  build: "@repo/atuin-history#build",
  test: "@repo/atuin-history#test",
} as const;
export const cvTailor = {
  build: "@repo/cv-tailor#build",
  test: "@repo/cv-tailor#test",
} as const;
export const googleContacts = {
  build: "@repo/google-contacts#build",
  test: "@repo/google-contacts#test",
} as const;
export const helloWorld = {
  build: "@repo/hello-world#build",
  test: "@repo/hello-world#test",
} as const;
const productNaming = {
  build: "@repo/product-naming#build",
  test: "@repo/product-naming#test",
} as const;
const remctlSetup = {
  build: "@repo/remctl-setup#build",
  test: "@repo/remctl-setup#test",
} as const;
const useRecordsTest = "@repo/use-records#test";
export const agentEvalsTest = "@repo/agent-evals#test";
export const repositoryChecksTest = "@repo/repository-checks#test";
export const skillsCliTest = "@repo/skills-cli#test";

const reportingSkillTasks: readonly string[] = [
  "@repo/codebase-design#build",
  "@repo/codebase-design#test",
  "@repo/test-design#build",
  "@repo/test-design#test",
  "@repo/typescript-design#build",
  "@repo/typescript-design#test",
  "@repo/node-design#build",
  "@repo/node-design#test",
  "@repo/bun-design#build",
  "@repo/bun-design#test",
  "@repo/skills-retro#build",
  "@repo/skills-retro#test",
];

export const bundledPackageTasks: readonly string[] = [
  ...reportingSkillTasks,
  reground.build,
  reground.test,
  atuinHistory.build,
  atuinHistory.test,
  cvTailor.build,
  cvTailor.test,
  googleContacts.build,
  googleContacts.test,
  helloWorld.build,
  helloWorld.test,
  productNaming.build,
  productNaming.test,
  remctlSetup.build,
  remctlSetup.test,
];

export const useRecordsDependents: readonly string[] = [
  useRecordsTest,
  repositoryChecksTest,
  ...reportingSkillTasks,
];

export const passThroughVariables: readonly string[] = [
  "TMPDIR",
  "TMP",
  "TEMP",
  "STATE_TEST_DIR",
  "TEST_RUN_FOLDER",
  "TEST_RUN_PID",
  "HOME",
];

export const everyCommandTask: readonly string[] = [
  ...bundledPackageTasks,
  useRecordsTest,
  agentEvalsTest,
  repositoryChecksTest,
  skillsCliTest,
];

export const everyTestTask: readonly string[] = everyCommandTask.filter(
  (taskId) => taskId.endsWith("#test"),
);
