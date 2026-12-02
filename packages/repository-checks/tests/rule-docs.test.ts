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

function ownKeys(value: unknown): readonly string[] {
  return typeof value === "object" && value !== null ? Object.keys(value) : [];
}

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

async function customRules(): Promise<readonly CustomRule[]> {
  const files = readdirSync(configFolder)
    .filter((name) => name.endsWith(".mjs"))
    .toSorted(byCodeUnit);
  const found: CustomRule[] = [];
  for (const file of files) {
    const loaded: unknown = await import(join(configFolder, file));
    const rules = ownValue(ownValue(loaded, "default"), "rules");
    for (const name of ownKeys(rules))
      found.push({
        file: `config/${file}`,
        name,
        url: ownValue(
          ownValue(ownValue(ownValue(rules, name), "meta"), "docs"),
          "url",
        ),
      });
  }
  return found;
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

test("the custom rule list is the one this test expects, so no rule escapes the docs check", async () => {
  const names = (await customRules())
    .map((rule) => rule.name)
    .toSorted(byCodeUnit);
  expect(names).toEqual(expectedCustomRules);
});

test("every custom ESLint rule has meta.docs.url pointing to its page with Why, Bad and Good sections", async () => {
  const refusals = (await customRules()).flatMap((rule) => {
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
