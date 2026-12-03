import type { commonCauses } from "agent-cli-kernel";
import { command, station } from "agent-cli-kernel";
import {
  noEffects,
  readOnlyStation,
  repositoryCauses,
} from "../shared/repository-causes.ts";
import type { SkillsState } from "../shared/state.ts";
import { pendingIdentity } from "../shared/state.ts";

const succeeded = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const unreadable =
  "DOMAIN_PRECONDITION_UNMET" satisfies keyof typeof commonCauses;

function scopeKeys(
  resources: readonly {
    readonly resource: string;
    readonly keys: readonly string[];
  }[],
): string[] {
  return resources.flatMap(({ resource, keys }) =>
    keys.map((key) => `${resource} ${key.replace(/^key:/, "")}`),
  );
}

export function pendingCommand(state: SkillsState, home: string) {
  return command({
    identity: pendingIdentity,
    route: ["pending"],
    summary:
      "List the changes (prune, stop-gate, agents sync, blocks sync) that started and never finished.",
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
        trigger: "The state folder was read, or does not exist yet.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Check each unfinished change by hand before running that command on the same scope again.",
          },
        },
        repairAction: null,
        independentObservable:
          "The state add-on report lists the unfinished operations.",
      }),
      station(repositoryCauses, {
        ...readOnlyStation,
        commandIdentity: pendingIdentity,
        causeCode: unreadable,
        trigger: "The state folder exists and cannot be read.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Repair the state folder the message names, then run pending again.",
          },
        },
        repairAction:
          "Repair: check the permissions of the state folder the message names (SKILLS_STATE_HOME), then run pending again.",
        independentObservable: "The state add-on report is not ok.",
      }),
    ],
    run: async (_input, context) => {
      const report = state.report();
      if (!report.ok && report.reason !== "missing")
        return context.result(
          { commandIdentity: pendingIdentity, causeCode: unreadable },
          {
            message: `The state folder ${home} is ${report.reason}. Repair: check its permissions and contents, then run pending again.`,
            data: null,
            effects: noEffects,
          },
        );
      const unfinished = report.ok
        ? await Promise.all(
            report.unfinished.map(async (entry) => {
              const record = await state.history(entry.operationId);
              return {
                operationId: entry.operationId,
                commandIdentity: entry.commandIdentity,
                effects: entry.effects,
                scope: record.ok
                  ? scopeKeys(record.history.scope.resources)
                  : [],
              };
            }),
          )
        : [];
      return context.result(
        { commandIdentity: pendingIdentity, causeCode: succeeded },
        {
          message: `${String(unfinished.length)} unfinished change${unfinished.length === 1 ? "" : "s"} in ${home}.`,
          data: { unfinished },
          effects: noEffects,
        },
      );
    },
  });
}
