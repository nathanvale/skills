export type Bundle = {
  readonly folder: string;
  readonly entry: string;
  readonly output: string;
};

export const workspaceGlobs = ["skills/*/*", "hooks/*/*", "packages/*"];

const buildPattern = /^bundle (\S+\.ts) (\S+\.mjs)$/;

function objectEntries(value: unknown): [string, unknown][] {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.entries(value)
    : [];
}

function own(value: unknown, key: string): unknown {
  return objectEntries(value).find(([name]) => name === key)?.[1];
}

export function workspaceBundle(
  folder: string,
  manifest: unknown,
): Bundle | undefined {
  const build = own(own(manifest, "scripts"), "build");
  const match = typeof build === "string" ? buildPattern.exec(build) : null;
  if (match === null) return undefined;
  const [, entry = "", output = ""] = match;
  return { folder, entry, output };
}

export function rootMapBundles(root: string, manifest: unknown): Bundle[] {
  return objectEntries(own(manifest, "bundles")).flatMap(([output, entry]) =>
    typeof entry === "string" ? [{ folder: root, entry, output }] : [],
  );
}
