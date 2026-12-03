import { expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { ESLint } from "eslint";
import { repositoryRoot } from "@repo/test-support";

setDefaultTimeout(60_000);

const root = repositoryRoot();
const refusal =
  "'yaml' import is restricted from being used. Use Bun's built-in reader: Bun.YAML, Bun.TOML or Bun.JSONC.";

async function findingsFor(relativePath: string, code: string) {
  const eslint = new ESLint({ cwd: root });
  const [result] = await eslint.lintText(code, {
    filePath: join(root, relativePath),
  });
  return (result?.messages ?? []).map((message) => ({
    ruleId: message.ruleId,
    message: message.message,
  }));
}

test("lint refuses a yaml import in a root script and names Bun's built-in reader", async () => {
  expect(
    await findingsFor(
      "plant-bun-readers.mjs",
      'import { parse } from "yaml";\nexport const read = parse;\n',
    ),
  ).toEqual([
    { ruleId: "@typescript-eslint/no-restricted-imports", message: refusal },
  ]);
});

test("lint lets a module that reads YAML through Bun.YAML pass", async () => {
  expect(
    await findingsFor(
      "plant-bun-readers.mjs",
      "export const read = (text) => Bun.YAML.parse(text);\n",
    ),
  ).toEqual([]);
});
