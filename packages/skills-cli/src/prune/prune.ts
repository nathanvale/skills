import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { commonCauses, ProgramResult } from "agent-cli-kernel";
import { changing, station } from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import type { PathParser } from "../shared/programs.ts";
import { checkoutRoot } from "../shared/programs.ts";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import type { SkillsState } from "../shared/state.ts";
import { pendingStep, realPathOf } from "../shared/state.ts";
import { ownValue, workspacePackages } from "../shared/workspace.ts";
import { turboBinary } from "../turbo/turbo.ts";

const completed = "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses;
const identity = "skills.prune";
const pruneMilliseconds = 10 * 60 * 1_000;
const unresolvedRepair =
  "Repair: run bun run start -- pending to see the out-dir and operation id, then check that out-dir by hand and prune into a new out-dir. That out-dir stays blocked until a qualified close exists.";

function entriesOf(value: unknown): [string, unknown][] {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.entries(value)
    : [];
}

function packageGraphConfig(root: string, folder: string): string {
  const parsed: unknown = JSON.parse(
    readFileSync(join(root, "turbo.json"), "utf8"),
  );
  const config = new Map(entriesOf(parsed));
  const flags = new Map(entriesOf(config.get("futureFlags")));
  flags.set("affectedUsingTaskInputs", false);
  config.set("futureFlags", Object.fromEntries(flags));
  const variant = join(folder, "turbo.package-graph.json");
  writeFileSync(variant, JSON.stringify(Object.fromEntries(config)));
  return variant;
}

function prunedManifestPresent(outDir: string): boolean {
  const file = join(outDir, "package.json");
  if (!existsSync(file)) return false;
  try {
    return (
      ownValue(JSON.parse(readFileSync(file, "utf8")), "workspaces") !==
      undefined
    );
  } catch {
    return false;
  }
}

function handoff(reason: string, text: string) {
  return {
    handoff: {
      owner: "human",
      reason,
      inspect: [pendingStep, { kind: "instruction", text }],
    },
  } as const;
}

const pruneStations = [
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: completed,
    trigger:
      "turbo prune exited 0 and the out-dir holds the pruned package.json.",
    guidance: { next: { kind: "done" } },
    repairAction: null,
    independentObservable: "<out-dir>/package.json exists with workspaces.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_PACKAGE_UNKNOWN",
    trigger: "No workspace package has the given name.",
    guidance: {
      next: {
        kind: "instruction",
        text: "Name a workspace package from the message, then prune again.",
      },
    },
    repairAction:
      "Repair: name a workspace package the message lists (bunx turbo ls), then prune again.",
    independentObservable: "No workspace package.json has that name.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_OUT_DIR_NOT_EMPTY",
    trigger: "The out-dir exists and holds files.",
    guidance: {
      next: {
        kind: "instruction",
        text: "Choose an empty or new out-dir, then prune again.",
      },
    },
    repairAction:
      "Repair: pass an --out-dir that does not exist or is empty, then prune again.",
    independentObservable: "readdir of the out-dir is not empty.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PROGRAM_MISSING",
    trigger: "The repository's turbo binary is missing.",
    guidance: {
      next: {
        kind: "instruction",
        text: "Install the repository's dependencies, then prune again.",
      },
    },
    repairAction:
      "Repair: run bun install --frozen-lockfile in the repository root, then prune again.",
    independentObservable: "<root>/node_modules/.bin/turbo does not exist.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_FAILED",
    trigger: "turbo prune exited non-zero.",
    guidance: handoff(
      "turbo prune exited non-zero.",
      "Read turbo's error in the message, remove the out-dir it may have filled, then prune again.",
    ),
    repairAction:
      "Repair: read turbo's error in the message, remove what it wrote in the out-dir, then prune again.",
    independentObservable: "turbo prune exited non-zero and stopped cleanly.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_UNCONFIRMED",
    trigger:
      "turbo prune did not stop cleanly, or exited 0 without writing the pruned package.json.",
    guidance: handoff(
      "The prune is not confirmed.",
      "Check the out-dir by hand.",
    ),
    repairAction: unresolvedRepair,
    independentObservable: "The prune.output read-back returned false.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_HELD",
    trigger: "Another prune into this out-dir is running.",
    guidance: handoff(
      "Another prune into this out-dir is running.",
      "Wait for that prune to end, then prune again.",
    ),
    repairAction:
      "Repair: run bun run start -- pending to see the other prune, wait for it to end, then run bun run prune again.",
    independentObservable: "The state add-on refused with held-lock.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_UNRESOLVED",
    trigger: "An earlier prune into this out-dir never finished.",
    guidance: handoff(
      "An earlier prune into this out-dir never finished.",
      "Check that out-dir by hand, then prune into a new out-dir.",
    ),
    repairAction: unresolvedRepair,
    independentObservable: "The state add-on refused with unresolved-case.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_UNAVAILABLE",
    trigger: "The state folder cannot take a change.",
    guidance: handoff(
      "The state folder cannot take a change.",
      "Repair the state folder (SKILLS_STATE_HOME) the message names.",
    ),
    repairAction:
      "Repair: check the state folder (SKILLS_STATE_HOME) the message names is a writable folder, then prune again.",
    independentObservable: "The state add-on refused the transaction.",
  }),
] as const;

type Looked =
  | {
      readonly kind: "refused";
      readonly cause:
        | "DOMAIN_PRUNE_PACKAGE_UNKNOWN"
        | "DOMAIN_PRUNE_OUT_DIR_NOT_EMPTY"
        | "DOMAIN_PROGRAM_MISSING";
      readonly message: string;
    }
  | { readonly kind: "ready"; readonly turbo: string };

function look(root: string, target: string, outDir: string): Looked {
  const names = workspacePackages(root).map((entry) => entry.name);
  if (!names.includes(target))
    return {
      kind: "refused",
      cause: "DOMAIN_PRUNE_PACKAGE_UNKNOWN",
      message: `No workspace package is named ${target}; known: ${names.join(", ")}. Repair: name one of those packages, then prune again.`,
    };
  if (existsSync(outDir) && readdirSync(outDir).length > 0)
    return {
      kind: "refused",
      cause: "DOMAIN_PRUNE_OUT_DIR_NOT_EMPTY",
      message: `The out-dir ${outDir} is not empty. Repair: pass an --out-dir that does not exist or is empty, then prune again.`,
    };
  const turbo = turboBinary(root);
  if (!existsSync(turbo))
    return {
      kind: "refused",
      cause: "DOMAIN_PROGRAM_MISSING",
      message: `${turbo} does not exist. Repair: run bun install --frozen-lockfile in ${root}, then prune again.`,
    };
  return { kind: "ready", turbo };
}

const unavailableRepair =
  "Repair: check the state folder (SKILLS_STATE_HOME) is a writable folder, then prune again.";

function refusalOf(kind: string) {
  if (kind === "held-lock")
    return {
      cause: "DOMAIN_PRUNE_HELD",
      repair:
        "Repair: run bun run start -- pending to see the other prune, wait for it to end, then run bun run prune again.",
    } as const;
  if (kind === "unresolved-case")
    return {
      cause: "DOMAIN_PRUNE_UNRESOLVED",
      repair: unresolvedRepair,
    } as const;
  return {
    cause: "DOMAIN_PRUNE_UNAVAILABLE",
    repair: unavailableRepair,
  } as const;
}

function pruneArgs(
  target: string,
  variant: string,
  outDir: string,
  root: string,
): string[] {
  return [
    "prune",
    target,
    "--production",
    `--root-turbo-json=${variant}`,
    `--out-dir=${outDir}`,
    `--cwd=${root}`,
  ];
}

function stoppedCleanly(result: ProgramResult, aborted: boolean): boolean {
  const details = programDetails(result);
  return (
    !aborted &&
    result.exitCode !== null &&
    result.terminationConfirmed &&
    details !== undefined &&
    !details.timedOut
  );
}

export function pruneCommand(state: SkillsState, parsePath: PathParser) {
  return changing({
    identity,
    route: ["prune"],
    summary:
      "Write one workspace package and its runtime dependencies to an out-dir with turbo prune --production.",
    input: {
      arguments: [
        {
          name: "package",
          summary: "The workspace package to prune, such as @repo/skills-cli.",
          required: true,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 214,
            choices: null,
            pattern: "^(@[a-z0-9-]+/)?[a-z0-9][a-z0-9._-]*$",
          },
        },
      ],
      options: [
        {
          name: "--out-dir",
          aliases: [],
          summary:
            "The folder to write, relative to the repository root; it must not exist or be empty.",
          required: true,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 4096,
            choices: null,
            pattern: null,
          },
        },
        rootOption,
      ],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: { programs: true },
    effectClass: "repository-local",
    effects: ["prune.output"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_PRUNE_HELD",
    unresolvedCaseCause: "DOMAIN_PRUNE_UNRESOLVED",
    stations: pruneStations,
    run: async (input, context) => {
      const root = resolve(input["--root"] ?? checkoutRoot);
      const outDir = realPathOf(resolve(root, input["--out-dir"]));
      const looked = look(root, input.package, outDir);
      if (looked.kind === "refused")
        return context.result(
          { commandIdentity: identity, causeCode: looked.cause },
          { message: looked.message, data: null, effects: noEffects },
        );
      const scratch = mkdtempSync(join(tmpdir(), "skills-prune-"));
      try {
        const variant = packageGraphConfig(root, scratch);
        const ran: { exitCode: number | null; stderr: string } = {
          exitCode: null,
          stderr: "",
        };
        const outcome = await state.transaction(
          context.state,
          {
            command: identity,
            scope: { resources: [{ resource: "out-dir", key: outDir }] },
            facts: { package: input.package, outDir },
          },
          async (transaction) => {
            const pruned = await transaction.record(
              "prune.output",
              (recorded) =>
                context.programs.domain(recorded).start({
                  executable: parsePath(looked.turbo),
                  args: pruneArgs(input.package, variant, outDir, root),
                  timeoutMilliseconds: pruneMilliseconds,
                  outputLimitBytes: 1_048_576,
                  shutdownMilliseconds: 5_000,
                }),
              (result) =>
                Promise.resolve(
                  stoppedCleanly(result, context.signal.aborted) &&
                    (result.exitCode !== 0 || prunedManifestPresent(outDir)),
                ),
            );
            ran.exitCode = pruned.exitCode;
            ran.stderr = pruned.stderr.trim();
          },
        );
        if (outcome.kind !== "ran") {
          const refused = refusalOf(outcome.kind);
          return context.result(
            { commandIdentity: identity, causeCode: refused.cause },
            {
              message: `Nothing was pruned into ${outDir}: ${outcome.kind}. ${refused.repair}`,
              data: null,
              effects: noEffects,
            },
          );
        }
        const proof = outcome.proof;
        if (proof.transactionState === "unchanged")
          return context.result(
            {
              commandIdentity: identity,
              causeCode: "DOMAIN_PRUNE_UNAVAILABLE",
            },
            {
              message: `Nothing was pruned into ${outDir}. ${unavailableRepair}`,
              data: null,
              effects: noEffects,
            },
          );
        if (proof.transactionState !== "completed")
          return context.result(
            {
              commandIdentity: identity,
              causeCode: "DOMAIN_PRUNE_UNCONFIRMED",
            },
            {
              message: `The prune of ${input.package} into ${outDir} is not confirmed: ${outDir}/package.json is missing or turbo did not stop cleanly. ${unresolvedRepair}`,
              data: null,
              transaction: proof,
            },
          );
        if (ran.exitCode !== 0)
          return context.result(
            { commandIdentity: identity, causeCode: "DOMAIN_PRUNE_FAILED" },
            {
              message: `turbo prune ${input.package} exited ${String(ran.exitCode)}: ${ran.stderr}. Repair: fix that error, remove what turbo wrote in ${outDir}, then prune again.`,
              data: null,
              transaction: proof,
            },
          );
        return context.result(
          { commandIdentity: identity, causeCode: completed },
          {
            message: `Pruned ${input.package} into ${outDir}.`,
            data: { package: input.package, outDir },
            transaction: proof,
          },
        );
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  });
}
