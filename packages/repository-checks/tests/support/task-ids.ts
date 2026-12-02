export const reground = {
  build: "@repo/coordinator-reground#build",
  test: "@repo/coordinator-reground#test",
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
export const agentEvalsTest = "@repo/agent-evals#test";
export const repositoryChecksTest = "@repo/repository-checks#test";
export const skillsCliTest = "@repo/skills-cli#test";
export const testDesignTest = "@repo/test-design#test";

export const bundledPackageTasks: readonly string[] = [
  reground.build,
  reground.test,
  cvTailor.build,
  cvTailor.test,
  googleContacts.build,
  googleContacts.test,
  helloWorld.build,
  helloWorld.test,
];

export const everyCommandTask: readonly string[] = [
  ...bundledPackageTasks,
  agentEvalsTest,
  repositoryChecksTest,
  skillsCliTest,
  testDesignTest,
];

export const everyTestTask: readonly string[] = everyCommandTask.filter(
  (taskId) => taskId.endsWith("#test"),
);
