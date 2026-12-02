import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type WorkspacePackage = {
  readonly folder: string;
  readonly name: string;
  readonly manifest: unknown;
};

export function ownValue(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.getOwnPropertyDescriptor(value, key)?.value
    : undefined;
}

export function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const listed: readonly unknown[] = value;
  return listed.flatMap((item) => (typeof item === "string" ? [item] : []));
}

function workspaceGlobsOf(manifest: unknown): string[] {
  const workspaces = ownValue(manifest, "workspaces");
  return Array.isArray(workspaces)
    ? strings(workspaces)
    : strings(ownValue(workspaces, "packages"));
}

function foldersOf(root: string, pattern: string): string[] {
  if (pattern === ".") return ["."];
  return [...new Bun.Glob(`${pattern}/package.json`).scanSync({ cwd: root })]
    .map((manifest) => manifest.slice(0, -"/package.json".length))
    .filter((folder) => !folder.split("/").includes("node_modules"));
}

export function workspacePackages(root: string): WorkspacePackage[] {
  const globs = workspaceGlobsOf(readJsonFile(join(root, "package.json")));
  const folders = [
    ...new Set(globs.flatMap((pattern) => foldersOf(root, pattern))),
  ].toSorted();
  return folders.flatMap((folder) => {
    const file = join(root, folder, "package.json");
    if (!existsSync(file)) return [];
    const manifest = readJsonFile(file);
    const name = ownValue(manifest, "name");
    return typeof name === "string" ? [{ folder, name, manifest }] : [];
  });
}
