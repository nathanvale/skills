import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot } from "@repo/test-support";

const root = repositoryRoot();
const configFolder = join(root, "config");
const docsFolder = "config/rule-docs";
const docsUrlPrefix = `https://github.com/nathanvale/skills/blob/main/${docsFolder}/`;
const requiredHeadings = ["## Why", "## Bad", "## Good"];

const expectedCustomRules = [
  "no-accumulating-spread",
  "no-chained-type-assertions",
  "no-comments",
  "no-host-path-literal",
  "no-in-operator",
  "no-locale-compare",
  "no-loose-source-with-subjects",
  "no-module-mocking",
  "no-reduce-accumulator-copy",
  "no-unknown-type-aliases",
  "no-widen-then-assert",
  "require-to-throw-message",
  "scripts-are-glue",
  "tests-no-sleep",
  "tests-use-test-folder",
];

type CustomRule = {
  readonly file: string;
  readonly name: string;
  readonly url: unknown;
};

function ownValue(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  const found: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
  return found;
}

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const readRuleMeta = `
const [folder, ...files] = process.argv.slice(1);
const rows = [];
for (const file of files) {
  const loaded = await import(folder + "/" + file);
  for (const [name, rule] of Object.entries(loaded.default?.rules ?? {}))
    rows.push({ file: "config/" + file, name, url: rule?.meta?.docs?.url });
}
process.stdout.write(JSON.stringify(rows));
`;

function customRules(): readonly CustomRule[] {
  const files = readdirSync(configFolder)
    .filter((name) => name.endsWith(".mjs"))
    .toSorted(byCodeUnit);
  const ran = Bun.spawnSync(
    [process.execPath, "-e", readRuleMeta, configFolder, ...files],
    { stdout: "pipe", stderr: "pipe", timeout: 20_000 },
  );
  if (ran.exitCode !== 0)
    throw new Error(
      `Loading config/*.mjs failed: ${ran.stderr.toString().trim()}. Repair: make each config/*.mjs import cleanly with bun, then run this test again.`,
    );
  const rows: unknown = JSON.parse(ran.stdout.toString());
  if (!Array.isArray(rows))
    throw new Error(
      "Loading config/*.mjs printed no rule list. Repair: check readRuleMeta in this test.",
    );
  return rows.map((row: unknown) => ({
    file: String(ownValue(row, "file")),
    name: String(ownValue(row, "name")),
    url: ownValue(row, "url"),
  }));
}

function docsRefusal(rule: CustomRule): string | undefined {
  const page = `${docsFolder}/${rule.name}.md`;
  const expectedUrl = `${docsUrlPrefix}${rule.name}.md`;
  if (rule.url !== expectedUrl)
    return `${rule.file} rule ${rule.name} has meta.docs.url ${JSON.stringify(rule.url)}. Repair: set meta.docs.url to "${expectedUrl}".`;
  const path = join(root, page);
  if (!existsSync(path))
    return `${rule.file} rule ${rule.name} points to ${page}, which does not exist. Repair: write ${page} with ${requiredHeadings.join(", ")} sections (why the rule exists, one bad and one good example).`;
  const text = readFileSync(path, "utf8");
  const missing = requiredHeadings.filter(
    (heading) => !text.split("\n").includes(heading),
  );
  return missing.length === 0
    ? undefined
    : `${page} has no ${missing.join(", ")} section. Repair: add ${missing.join(", ")} to ${page}.`;
}

test("the custom rule list is the one this test expects, so no rule escapes the docs check", () => {
  const names = customRules()
    .map((rule) => rule.name)
    .toSorted(byCodeUnit);
  expect(names).toEqual(expectedCustomRules);
});

test("every custom ESLint rule has meta.docs.url pointing to its page with Why, Bad and Good sections", () => {
  const refusals = customRules().flatMap((rule) => {
    const refusal = docsRefusal(rule);
    return refusal === undefined ? [] : [refusal];
  });
  expect(refusals).toEqual([]);
});

test("every rule docs page belongs to a custom rule", () => {
  const pages = readdirSync(join(root, docsFolder))
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.slice(0, -".md".length))
    .toSorted(byCodeUnit);
  expect(pages).toEqual(expectedCustomRules);
});
