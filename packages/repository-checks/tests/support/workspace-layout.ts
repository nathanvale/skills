import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { entriesOf } from "./json-entries.ts";

type Manifest = {
  readonly folder: string;
  readonly name: unknown;
  readonly isPrivate: unknown;
  readonly exportKeys: readonly string[] | undefined;
  readonly hasBin: boolean;
  readonly dependencies: readonly string[];
  readonly testScript: unknown;
};

const workspaceGlobs = ["skills/*/*", "hooks/*/*", "packages/*"];
const devOnlyPackages = ["@repo/bundler", "@repo/test-support"];
const guardedTestScript = "test-run tests";
const testDeclaration =
  /^\s*(?:test|it)(?:\.(?:skip|only|todo|failing|serial|concurrent))?(?:\.(?:if|each|skipIf|todoIf)\([^\n]*?\))?\(/gm;

function own(value: unknown, key: string): unknown {
  return new Map(entriesOf(value)).get(key);
}

function keysOf(value: unknown): string[] {
  return entriesOf(value).map(([key]) => key);
}

export function workspaceManifests(root: string): Manifest[] {
  return workspaceGlobs
    .flatMap((pattern) => [
      ...new Bun.Glob(`${pattern}/package.json`).scanSync({ cwd: root }),
    ])
    .toSorted()
    .map((path) => {
      const manifest: unknown = JSON.parse(
        readFileSync(join(root, path), "utf8"),
      );
      const exportsField = own(manifest, "exports");
      return {
        folder: path.slice(0, -"/package.json".length),
        name: own(manifest, "name"),
        isPrivate: own(manifest, "private"),
        exportKeys:
          exportsField === undefined ? undefined : keysOf(exportsField),
        hasBin: own(manifest, "bin") !== undefined,
        dependencies: keysOf(own(manifest, "dependencies")),
        testScript: own(own(manifest, "scripts"), "test"),
      };
    });
}

function expectedName(folder: string): string {
  const [area = "", bucket = "", leaf = ""] = folder.split("/");
  if (area === "hooks") return `@repo/${bucket}-${leaf}`;
  if (area === "skills") return `@repo/${leaf}`;
  return `@repo/${bucket}`;
}

function captured(
  root: string,
  globs: readonly string[],
  pattern: RegExp,
): string[] {
  return globs.flatMap((glob) =>
    [...new Bun.Glob(glob).scanSync({ cwd: root })].flatMap((path) =>
      [...readFileSync(join(root, path), "utf8").matchAll(pattern)].map(
        (match) => match[1] ?? "",
      ),
    ),
  );
}

function importedSpecifiers(root: string): Set<string> {
  return new Set([
    ...captured(
      root,
      workspaceGlobs.map((glob) => `${glob}/{src,tests}/**/*.ts`),
      /from "(@repo\/[^"]+)"/g,
    ),
    ...captured(
      root,
      ["bunfig.toml", ...workspaceGlobs.map((glob) => `${glob}/bunfig.toml`)],
      /"(@repo\/[^"]+)"/g,
    ),
  ]);
}

function exportProblems(manifest: Manifest, imported: Set<string>): string[] {
  const name = String(manifest.name);
  const used = [...imported]
    .filter(
      (specifier) => specifier === name || specifier.startsWith(`${name}/`),
    )
    .map((specifier) => `.${specifier.slice(name.length)}`);
  if (used.length === 0)
    return manifest.exportKeys === undefined
      ? []
      : [
          `${manifest.folder}: nothing imports ${name}, so it has no "exports". Repair: remove "exports".`,
        ];
  const keys = manifest.exportKeys ?? [];
  return [
    ...(keys.includes(".")
      ? []
      : [
          `${manifest.folder}: ${name} is imported, so its "exports" needs one "." entry. Repair: add "exports": { ".": "./src/<entry>.ts" }.`,
        ]),
    ...used
      .filter((key) => key !== "." && !keys.includes(key))
      .map(
        (key) =>
          `${manifest.folder}: ${name}${key.slice(1)} is imported or preloaded, but "exports" has no "${key}". Repair: add it.`,
      ),
    ...keys
      .filter((key) => key !== "." && !used.includes(key))
      .map(
        (key) =>
          `${manifest.folder}: export "${key}" is named by no import or tool. Repair: remove it.`,
      ),
  ];
}

function hasTestFiles(root: string, folder: string): boolean {
  return (
    new Bun.Glob(`${folder}/tests/**/*.test.ts`).scanSync({ cwd: root }).next()
      .done !== true
  );
}

export function layoutProblems(root: string, sourceRoot = root): string[] {
  const manifests = workspaceManifests(root);
  const imported = importedSpecifiers(sourceRoot);
  return [
    ...["src", "tests"]
      .filter((folder) => existsSync(join(root, folder)))
      .map(
        (folder) =>
          `${folder}/ exists at the root. Repair: move its files into the package that owns them.`,
      ),
    ...manifests.flatMap((manifest) => [
      ...(manifest.isPrivate === true
        ? []
        : [
            `${manifest.folder}: package.json lacks "private": true. Repair: add it; no workspace package is published.`,
          ]),
      ...(manifest.name === expectedName(manifest.folder)
        ? []
        : [
            `${manifest.folder}: package name ${JSON.stringify(manifest.name)} should be ${expectedName(manifest.folder)}. Repair: rename it.`,
          ]),
      ...exportProblems(manifest, imported),
      ...manifest.dependencies
        .filter((dependency) => devOnlyPackages.includes(dependency))
        .map(
          (dependency) =>
            `${manifest.folder}: ${dependency} is a runtime dependency. Repair: list it under devDependencies.`,
        ),
      ...(hasTestFiles(root, manifest.folder) &&
      manifest.testScript !== guardedTestScript
        ? [
            `${manifest.folder}: its test script is ${JSON.stringify(manifest.testScript)}. Repair: make it "${guardedTestScript}", so the run folder guard holds.`,
          ]
        : []),
    ]),
  ];
}

export function testDeclarations(
  root: string,
  path: string,
): number | undefined {
  const file = join(root, path);
  return existsSync(file)
    ? (readFileSync(file, "utf8").match(testDeclaration) ?? []).length
    : undefined;
}
