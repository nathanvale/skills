import { realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { ResolvedRouteRoots } from "./rules.ts";
import { nonEmptyEnv } from "./rules.ts";

export type ResolvedDoctorPaths = ResolvedRouteRoots & {
  readonly home: string | undefined;
  readonly pinFile: string;
};

export async function resolveRealPathWithAncestors(
  targetPath: string,
  cwd: string,
): Promise<string> {
  const absolute = resolve(cwd, targetPath);
  const tailSegments: string[] = [];
  let cursor = absolute;

  while (true) {
    try {
      const resolved = await realpath(cursor);
      return tailSegments.length === 0
        ? resolved
        : join(resolved, ...tailSegments.reverse());
    } catch {
      const parent = dirname(cursor);
      if (parent === cursor) {
        return absolute;
      }
      tailSegments.push(basename(cursor));
      cursor = parent;
    }
  }
}

export async function resolveDoctorPaths(options: {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly pinFile: string;
}): Promise<ResolvedDoctorPaths> {
  const rawHome = nonEmptyEnv(options.env.HOME);
  const resolvedHomeBase =
    rawHome !== undefined ? resolve(options.cwd, rawHome) : undefined;
  const rawMiseDataDir =
    nonEmptyEnv(options.env.MISE_DATA_DIR) ??
    (resolvedHomeBase !== undefined
      ? join(resolvedHomeBase, ".local", "share", "mise")
      : undefined);
  const rawMiseGlobalConfigFile = nonEmptyEnv(
    options.env.MISE_GLOBAL_CONFIG_FILE,
  );
  const rawHomebrewPrefix =
    nonEmptyEnv(options.env.HOMEBREW_PREFIX) ??
    ["", "opt", "homebrew"].join("/");

  const [
    home,
    installerBinDir,
    miseDataDir,
    miseGlobalConfigFile,
    homebrewPrefix,
    pinFile,
  ] = await Promise.all([
    rawHome !== undefined
      ? resolveRealPathWithAncestors(rawHome, options.cwd)
      : Promise.resolve(undefined),
    resolvedHomeBase !== undefined
      ? resolveRealPathWithAncestors(
          join(resolvedHomeBase, ".atuin", "bin"),
          options.cwd,
        )
      : Promise.resolve(undefined),
    rawMiseDataDir !== undefined
      ? resolveRealPathWithAncestors(rawMiseDataDir, options.cwd)
      : Promise.resolve(undefined),
    rawMiseGlobalConfigFile !== undefined
      ? resolveRealPathWithAncestors(rawMiseGlobalConfigFile, options.cwd)
      : Promise.resolve(undefined),
    resolveRealPathWithAncestors(rawHomebrewPrefix, options.cwd),
    resolveRealPathWithAncestors(options.pinFile, options.cwd),
  ]);

  return {
    home,
    installerBinDir,
    miseDataDir,
    miseGlobalConfigFile,
    homebrewPrefix,
    pinFile,
  };
}
