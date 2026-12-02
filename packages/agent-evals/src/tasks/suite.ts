import type { EvalTask } from "../task.ts";
import { addSkill } from "./add-skill.ts";
import { addTurboTask } from "./add-turbo-task.ts";
import { canaryImpossible } from "./canary-impossible.ts";
import { fixFailingTest } from "./fix-failing-test.ts";
import { renameGlossaryTerm } from "./rename-glossary-term.ts";
import { reportAffectedTasks } from "./report-affected-tasks.ts";

const defaultSuite: readonly EvalTask[] = [
  addSkill,
  fixFailingTest,
  renameGlossaryTerm,
  addTurboTask,
  reportAffectedTasks,
];

const namedOnlyTasks: readonly EvalTask[] = [canaryImpossible];

export function selectTasks(names: readonly string[]): EvalTask[] {
  if (names.length === 0) return [...defaultSuite];
  const known = [...defaultSuite, ...namedOnlyTasks];
  return names.map((name) => {
    const task = known.find((candidate) => candidate.name === name);
    if (task === undefined)
      throw new Error(
        `Unknown eval task ${JSON.stringify(name)}. Repair: pass one of ${known.map((candidate) => candidate.name).join(", ")}.`,
      );
    return task;
  });
}
