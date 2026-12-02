import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { commonCauses } from "agent-cli-kernel";
import { changing, command, station } from "agent-cli-kernel";
import { programDetails } from "agent-cli-kernel/addons/programs";
import type { stateAddon } from "agent-cli-kernel/addons/state";
import type { PathParser } from "../shared/programs.ts";
import { checkoutRoot } from "../shared/programs.ts";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import { packageGraphConfig } from "./rules.ts";

type State = ReturnType<typeof stateAddon>;

const identity = "skills.prune";
const pendingIdentity = "skills.prune.pending";
const completed = "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses;
const succeeded = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const unreadable =
  "DOMAIN_PRECONDITION_UNMET" satisfies keyof typeof commonCauses;
const pruneMilliseconds = 120_000;
const unresolvedRepair =
  "Run skills prune pending to see the operation id and out folder, then check that folder by hand or prune into a new --out-dir. That folder stays blocked until a qualified close exists.";
const pendingStep = {
  kind: "command",
  command: pendingIdentity,
  args: [],
} as const;

function pendingHandoff(reason: string) {
  return {
    handoff: { owner: "human", reason, inspect: [pendingStep] },
  } as const;
}

function instructionHandoff(reason: string, text: string) {
  return {
    handoff: {
      owner: "human",
      reason,
      inspect: [{ kind: "instruction", text }],
    },
  } as const;
}

const pruneStations = [
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: completed,
    trigger: "turbo prune exited 0 and the out folder holds package.json.",
    guidance: { next: { kind: "done" } },
    repairAction: null,
    independentObservable: "<out-dir>/package.json exists after the run.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_FAILED",
    trigger: "turbo prune stopped cleanly with a non-zero exit.",
    guidance: instructionHandoff(
      "turbo prune exited non-zero.",
      "Read turbo's error in the message, fix the package name or workspace, then prune again.",
    ),
    repairAction:
      "Read turbo's error in the message (often an unknown package name), fix it, then prune again.",
    independentObservable: "turbo exited non-zero.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_UNCONFIRMED",
    trigger: "turbo prune was started and its stop or output is not confirmed.",
    guidance: pendingHandoff("The prune started and is not confirmed."),
    repairAction: unresolvedRepair,
    independentObservable:
      "turbo timed out, was killed, or left no package.json in the out folder.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_HELD",
    trigger: "Another prune into this out folder is running.",
    guidance: pendingHandoff("Another prune into this out folder is running."),
    repairAction:
      "Wait for that prune to end, or prune into another --out-dir.",
    independentObservable: "The out folder's scope lock is held.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_UNRESOLVED",
    trigger: "An earlier prune into this out folder never finished.",
    guidance: pendingHandoff(
      "An earlier prune into this out folder never finished.",
    ),
    repairAction: unresolvedRepair,
    independentObservable: "skills prune pending lists this out folder.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PRUNE_UNAVAILABLE",
    trigger: "The prune state cannot take a change.",
    guidance: instructionHandoff(
      "The prune state cannot take a change.",
      "Read the message, then repair the folder SKILLS_STATE_DIR names (or the XDG state folder).",
    ),
    repairAction:
      "Read the message, then repair the folder SKILLS_STATE_DIR names (or the XDG state folder).",
    independentObservable: "The state add-on refused the transaction.",
  }),
  station(repositoryCauses, {
    ...readOnlyStation,
    commandIdentity: identity,
    causeCode: "DOMAIN_PROGRAM_MISSING",
    trigger: "node_modules/.bin/turbo is missing from the repository root.",
    guidance: {
      next: {
        kind: "instruction",
        text: "Run bun install --frozen-lockfile, then prune again.",
      },
    },
    repairAction: "Run bun install --frozen-lockfile, then prune again.",
    independentObservable: "<root>/node_modules/.bin/turbo does not exist.",
  }),
];

function pruneInput() {
  return {
    arguments: [
      {
        name: "package",
        summary: "Workspace package to prune, such as @repo/hello-world.",
        required: true,
        value: {
          kind: "string",
          minLength: 1,
          maxLength: 214,
          choices: null,
          pattern: "[^-].*",
        },
      },
    ],
    options: [
      rootOption,
      {
        name: "--out-dir",
        aliases: [],
        summary:
          "Folder turbo writes the pruned workspace to (default <root>/out).",
        required: false,
        repeatable: false,
        value: {
          kind: "string",
          minLength: 1,
          maxLength: 4096,
          choices: null,
          pattern: null,
        },
      },
    ],
    constraints: [],
    deadlineSupported: false,
    additionalArguments: false,
    additionalOptions: false,
  } as const;
}

export function pruneCommands(state: State, parsePath: PathParser) {
  const prune = changing({
    identity,
    route: ["prune"],
    summary:
      "Prune one workspace package with its runtime dependencies only (turbo prune --production, with affectedUsingTaskInputs off).",
    input: pruneInput(),
    capabilities: { programs: true },
    effectClass: "external",
    effects: ["prune.output"],
    ifNoResult: state.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_PRUNE_HELD",
    unresolvedCaseCause: "DOMAIN_PRUNE_UNRESOLVED",
    stations: pruneStations,
    run: async (input, context) => {
      const root = resolve(input["--root"] ?? checkoutRoot);
      const outDir = resolve(root, input["--out-dir"] ?? "out");
      const turbo = join(root, "node_modules", ".bin", "turbo");
      if (!existsSync(turbo))
        return context.result(
          { commandIdentity: identity, causeCode: "DOMAIN_PROGRAM_MISSING" },
          {
            message: `No turbo at ${turbo}. Repair: run bun install --frozen-lockfile, then prune again.`,
            data: null,
            effects: noEffects,
          },
        );
      const configFolder = mkdtempSync(join(tmpdir(), "prune-config-"));
      const config = join(configFolder, "turbo.package-graph.json");
      writeFileSync(
        config,
        packageGraphConfig(
          JSON.parse(readFileSync(join(root, "turbo.json"), "utf8")),
        ),
      );
      let exitCode: number | null = null;
      let stderr = "";
      try {
        const outcome = await state.transaction(
          context.state,
          {
            command: identity,
            scope: { resources: [{ resource: "out-dir", path: outDir }] },
            facts: { package: input.package, outDir },
          },
          async (transaction) => {
            const ran = await transaction.record(
              "prune.output",
              (recorded) =>
                context.programs.domain(recorded).start({
                  executable: parsePath(turbo),
                  args: [
                    `--cwd=${root}`,
                    "prune",
                    input.package,
                    "--production",
                    `--root-turbo-json=${config}`,
                    `--out-dir=${outDir}`,
                  ],
                  timeoutMilliseconds: pruneMilliseconds,
                  outputLimitBytes: 1_048_576,
                  shutdownMilliseconds: 2_000,
                }),
              (result) => {
                const details = programDetails(result);
                return Promise.resolve(
                  !context.signal.aborted &&
                    result.exitCode !== null &&
                    result.terminationConfirmed &&
                    details !== undefined &&
                    !details.timedOut &&
                    (result.exitCode !== 0 ||
                      existsSync(join(outDir, "package.json"))),
                );
              },
            );
            exitCode = ran.exitCode;
            stderr = ran.stderr.trim();
          },
        );
        if (outcome.kind !== "ran") {
          const causeCode =
            outcome.kind === "held-lock"
              ? "DOMAIN_PRUNE_HELD"
              : outcome.kind === "unresolved-case"
                ? "DOMAIN_PRUNE_UNRESOLVED"
                : "DOMAIN_PRUNE_UNAVAILABLE";
          return context.result(
            { commandIdentity: identity, causeCode },
            {
              message: `Nothing was pruned into ${outDir}: ${outcome.kind}.`,
              data: null,
              effects: noEffects,
            },
          );
        }
        if (outcome.proof.transactionState === "unchanged")
          return context.result(
            {
              commandIdentity: identity,
              causeCode: "DOMAIN_PRUNE_UNAVAILABLE",
            },
            {
              message: `Nothing was pruned into ${outDir}.`,
              data: null,
              effects: noEffects,
            },
          );
        if (outcome.proof.transactionState !== "completed")
          return context.result(
            {
              commandIdentity: identity,
              causeCode: "DOMAIN_PRUNE_UNCONFIRMED",
            },
            {
              message: `The prune of ${input.package} into ${outDir} is not confirmed. Repair: ${unresolvedRepair}`,
              data: null,
              transaction: outcome.proof,
            },
          );
        if (exitCode !== 0)
          return context.result(
            { commandIdentity: identity, causeCode: "DOMAIN_PRUNE_FAILED" },
            {
              message: `turbo prune ${input.package} exited ${String(exitCode)}${stderr === "" ? "" : `: ${stderr}`}`,
              data: null,
              transaction: outcome.proof,
            },
          );
        return context.result(
          { commandIdentity: identity, causeCode: completed },
          {
            message: `Pruned ${input.package} into ${outDir}.`,
            data: { package: input.package, outDir },
            transaction: outcome.proof,
          },
        );
      } finally {
        rmSync(configFolder, { recursive: true, force: true });
      }
    },
  });

  const pending = command({
    identity: pendingIdentity,
    route: ["prune", "pending"],
    summary: "List the prunes that never finished, with their out folders.",
    input: {
      arguments: [],
      options: [],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
    },
    capabilities: {},
    stations: [
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: pendingIdentity,
        causeCode: succeeded,
        trigger: "The prune state was read.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Check each unfinished prune's out folder before pruning into it again.",
          },
        },
        repairAction: null,
        independentObservable: "The state add-on report was read.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: pendingIdentity,
        causeCode: unreadable,
        trigger: "The prune state cannot be read.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Repair the state folder, then run this command again.",
          },
        },
        repairAction:
          "Read the message and repair the folder SKILLS_STATE_DIR names (or the XDG state folder).",
        independentObservable:
          "The state add-on report is unreadable or corrupt.",
      }),
    ],
    run: async (_input, context) => {
      const report = state.report();
      if (!report.ok && report.reason !== "missing")
        return context.result(
          { commandIdentity: pendingIdentity, causeCode: unreadable },
          {
            message: `The prune state is ${report.reason}.`,
            data: null,
            effects: noEffects,
          },
        );
      const unfinished = report.ok
        ? await Promise.all(
            report.unfinished.map(async (entry) => {
              const record = await state.history(entry.operationId);
              const outDir = record.ok
                ? (record.history.scope.resources.find(
                    (item) => item.resource === "out-dir",
                  )?.keys[0] ?? null)
                : null;
              return {
                operationId: entry.operationId,
                outDir,
                effects: entry.effects,
              };
            }),
          )
        : [];
      return context.result(
        { commandIdentity: pendingIdentity, causeCode: succeeded },
        {
          message: `${String(unfinished.length)} unfinished prunes.`,
          data: { unfinished },
          effects: noEffects,
        },
      );
    },
  });

  return [prune, pending] as const;
}
