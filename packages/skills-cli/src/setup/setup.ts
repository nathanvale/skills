import { resolve } from "node:path";
import type { commonCauses } from "agent-cli-kernel";
import { command, station } from "agent-cli-kernel";
import {
  agentEnvWarning,
  agentEnvWords,
  inspectTurborepoSkill,
} from "../doctor/doctor.ts";
import type { PathParser } from "../shared/programs.ts";
import { checkoutRoot } from "../shared/programs.ts";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
  rootOption,
} from "../shared/repository-causes.ts";
import { boundedMessage, failureWords } from "../turbo/rules.ts";
import { runTurboTasks } from "../turbo/turbo.ts";

const succeeded = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const identity = "skills.setup";
const tasksRepair =
  "read each failed task's log file above, fix the failure (run bun install --frozen-lockfile first in a fresh worktree), then run bun run setup again.";

function doctorStop(home: string | undefined): string | null {
  const report = inspectTurborepoSkill(home, undefined);
  const missing = report.findings.filter(
    (finding) => finding.skillFile === null,
  );
  if (missing.length === 0) return null;
  return `Setup stopped at the doctor step: ${missing
    .map(
      (finding) =>
        `${finding.agent} has no turborepo skill under ${report.home}. Repair: ${finding.installCommand}, then run bun run setup again`,
    )
    .join("; ")}.`;
}

export function setupCommand(
  parsePath: PathParser,
  environment: Readonly<Record<string, string | undefined>>,
) {
  return command({
    identity,
    route: ["setup"],
    summary:
      "Get a fresh worktree ready: run the doctor's checks, then turbo run build test through the shared cache.",
    input: {
      arguments: [],
      options: [
        {
          name: "--home",
          aliases: [],
          summary:
            "Home directory whose agent installs the doctor step checks (defaults to the current user's home directory).",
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
        rootOption,
      ],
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
          "The doctor's checks passed and turbo run build test exited 0.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable: "Both steps passed.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_SETUP_DOCTOR_STEP_FAILED",
        trigger: "The doctor step found an agent without the turborepo skill.",
        guidance: {
          next: { kind: "command", command: "skills.doctor", args: [] },
        },
        repairAction:
          "Repair: run bun run doctor, run the install command it names for that agent, then run bun run setup again.",
        independentObservable: "The doctor's check names a missing skill.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: identity,
        causeCode: "DOMAIN_SETUP_TASKS_STEP_FAILED",
        trigger: "turbo run build test failed or could not start.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Fix each failed task the message names, then run setup again.",
          },
        },
        repairAction: `Repair: ${tasksRepair}`,
        independentObservable: "turbo run build test exited non-zero.",
      }),
    ],
    run: async (input, context) => {
      const stopped = doctorStop(input["--home"]);
      if (stopped !== null)
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_SETUP_DOCTOR_STEP_FAILED",
          },
          { message: stopped, data: null, effects: noEffects },
        );
      const root = resolve(input["--root"] ?? checkoutRoot);
      const ran = await runTurboTasks(context.programs, parsePath, root, [
        "build",
        "test",
      ]);
      if (ran.kind !== "passed")
        return context.result(
          {
            commandIdentity: identity,
            causeCode: "DOMAIN_SETUP_TASKS_STEP_FAILED",
          },
          {
            message: boundedMessage(
              `Setup stopped at the tasks step: ${ran.kind === "missing" ? `turbo cannot run (${ran.detail})` : `failed: ${failureWords(ran.failed, ran.note)}`}`,
              ran.kind === "missing" ? "" : ran.output,
              tasksRepair,
            ),
            data: null,
            effects: noEffects,
          },
        );
      return context.result(
        { commandIdentity: identity, causeCode: succeeded },
        {
          message: `Ready.${agentEnvWords(agentEnvWarning(environment))}`,
          data: { root },
          effects: noEffects,
        },
      );
    },
  });
}
