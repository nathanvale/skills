import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";

const FALLOW_CACHE_WARN_BYTES = 512 * 1024 * 1024;

const FALLOW_CACHE_PRUNE_COMMAND = "bunx fallow audit-cache prune";

type FallowCacheSize = {
  readonly folder: string;
  readonly bytes: number;
  readonly warning: string | null;
};

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");

function folderBytes(path: string): number {
  let entries;
  try {
    entries = readdirSync(path, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of entries) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) total += folderBytes(child);
    else if (entry.isFile()) total += lstatSync(child).size;
  }
  return total;
}

function megabytes(bytes: number): string {
  return `${String(Math.round(bytes / (1024 * 1024)))} MB`;
}

export function inspectFallowCache(root: string | undefined): FallowCacheSize {
  const folder = join(root ?? repositoryRoot, ".fallow");
  const bytes = folderBytes(folder);
  return {
    folder,
    bytes,
    warning:
      bytes > FALLOW_CACHE_WARN_BYTES
        ? `[fallow-cache] ${folder} holds ${megabytes(bytes)}, above ${megabytes(FALLOW_CACHE_WARN_BYTES)}. Repair: ${FALLOW_CACHE_PRUNE_COMMAND}`
        : null,
  };
}
