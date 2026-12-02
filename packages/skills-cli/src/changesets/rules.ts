const packageSource =
  /^(?:skills\/[^/]+\/[^/]+|hooks\/[^/]+\/[^/]+|packages\/[^/]+)\/src\//;

const changesetFile = /^\.changeset\/[^/]+\.md$/;

export function isGatedPath(path: string): boolean {
  return (
    path === "package.json" ||
    path.endsWith("/package.json") ||
    packageSource.test(path)
  );
}

export function isChangesetPath(path: string): boolean {
  return changesetFile.test(path) && path !== ".changeset/README.md";
}

export function nulSeparated(text: string): string[] {
  return text.split("\0").filter((path) => path !== "");
}
