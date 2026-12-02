import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import type { ProgramsCapability } from "agent-cli-kernel";
import type { commonCauses } from "agent-cli-kernel";
import { command, station } from "agent-cli-kernel";
import type { PathParser } from "../shared/programs.ts";
import { checkoutRoot, runProgram } from "../shared/programs.ts";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import type { Bundle } from "./rules.ts";
import { rootMapBundles, workspaceBundle, workspaceGlobs } from "./rules.ts";

const succeeded = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const identity = "skills.bundles.check";
const bundleMilliseconds = 120_000;
const rebuildRepair =
  "run bun install --frozen-lockfile, then turbo run build --force, and commit each dist/ file the message names.";

function readManifest(folder: string): unknown {
  return JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
}

function bundlesOf(root: string): Bundle[] {
  const workspace = workspaceGlobs.flatMap((pattern) =>
    [...new Bun.Glob(`${pattern}/package.json`).scanSync({ cwd: root })].map(
      (manifest) => join(root, manifest, ".."),
    ),
  );
  return [
    ...workspace.flatMap((folder) => {
      const bundle = workspaceBundle(folder, readManifest(folder));
      return bundle === undefined ? [] : [bundle];
    }),
    ...rootMapBundles(root, readManifest(root)),
  ].toSorted((a, b) =>
    join(a.folder, a.output) < join(b.folder, b.output) ? -1 : 1,
  );
}

type Comparison =
  | {
      readonly kind: "checked";
      readonly count: number;
      readonly stale: string[];
    }
  | { readonly kind: "failed"; readonly detail: string };

async function compareBundles(
  programs: ProgramsCapability,
  parsePath: PathParser,
  root: string,
  scratch: string,
): Promise<Comparison> {
  const bundles = bundlesOf(root);
  const bun = parsePath(process.execPath);
  const bundler = join(root, "packages", "bundler", "bin", "bundle");
  const stale: string[] = [];
  for (const [index, bundle] of bundles.entries()) {
    const fresh = join(scratch, String(index), bundle.output);
    const named = relative(root, join(bundle.folder, bundle.output));
    const committed = join(bundle.folder, bundle.output);
    const built = await runProgram(
      programs,
      bun,
      [
        `--cwd=${bundle.folder}`,
        bundler,
        bundle.entry,
        fresh,
        `--committed-output=${committed}`,
      ],
      bundleMilliseconds,
    );
    if (!built.ok)
      return { kind: "failed", detail: `${named}: ${built.detail}` };
    for (const suffix of ["", ".map"]) {
      const committedFile = `${committed}${suffix}`;
      if (!existsSync(committedFile)) stale.push(`${named}${suffix} (missing)`);
      else if (
        !readFileSync(committedFile).equals(readFileSync(`${fresh}${suffix}`))
      )
        stale.push(`${named}${suffix}`);
    }
  }
  return { kind: "checked", count: bundles.length, stale };
}

export function bundlesCheckCommand(parsePath: PathParser) {
  return command({
    identity,
    route: ["bundles", "check"],
    summary:
      "Check that every committed workspace bundle and its source map match a fresh build with @repo/bundler.",
    input: {
      arguments: [],
      options: [rootOption],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: { programs: true },
    stations: [
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: succeeded,
        trigger:
          "Every committed bundle and its source map match a fresh build byte for byte.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable:
          "A fresh build of each bundle and its map equals its committed dist/ files.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_BUNDLES_STALE",
        trigger:
          "A committed bundle or its source map differs from a fresh build, or is missing.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Rebuild the named bundles, commit them, then run bundles check again.",
          },
        },
        repairAction: rebuildRepair,
        independentObservable:
          "At least one committed dist/ file differs from its fresh build.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_BUNDLE_BUILD_FAILED",
        trigger: "@repo/bundler could not build a bundle the check names.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Repair the build error the message names, then run bundles check again.",
          },
        },
        repairAction:
          "Fix the entry or bundler error in the message (the bundler prints its own repair), then run bundles check again.",
        independentObservable: "The bundler exited non-zero or timed out.",
      }),
    ],
    run: async (input, context) => {
      const root = resolve(input["--root"] ?? checkoutRoot);
      const scratch = mkdtempSync(join(tmpdir(), "bundles-check-"));
      try {
        const compared = await compareBundles(
          context.programs,
          parsePath,
          root,
          scratch,
        );
        if (compared.kind === "failed")
          return context.result(
            {
              commandIdentity: identity,
              causeCode: "DOMAIN_BUNDLE_BUILD_FAILED",
            },
            {
              message: `Bundle build failed for ${compared.detail}`,
              data: null,
              effects: noEffects,
            },
          );
        if (compared.stale.length > 0)
          return context.result(
            { commandIdentity: identity, causeCode: "DOMAIN_BUNDLES_STALE" },
            {
              message: `Stale bundles: ${compared.stale.join(", ")}. Repair: ${rebuildRepair}`,
              data: null,
              effects: noEffects,
            },
          );
        return context.result(
          { commandIdentity: identity, causeCode: succeeded },
          {
            message: `Verified ${String(compared.count)} workspace bundle${compared.count === 1 ? "" : "s"} and source map${compared.count === 1 ? "" : "s"} match fresh builds.`,
            data: { root, checked: compared.count },
            effects: noEffects,
          },
        );
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  });
}
