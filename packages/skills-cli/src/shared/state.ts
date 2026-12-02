import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { stateAddon } from "agent-cli-kernel/addons/state";
import { xdgBaseFolder } from "agent-cli-kernel/xdg-base";

export type SkillsState = ReturnType<typeof stateAddon>;

export const pendingIdentity = "skills.pending";

export const pendingStep = {
  kind: "command",
  command: pendingIdentity,
  args: [],
} as const;

export function skillsStateHome(
  environment: Readonly<Record<string, string | undefined>>,
): string {
  const configured = environment.SKILLS_STATE_HOME;
  if (configured !== undefined && configured !== "") return resolve(configured);
  const base = xdgBaseFolder(environment, "state");
  if (base === undefined)
    throw new Error(
      "No state folder: SKILLS_STATE_HOME, XDG_STATE_HOME and HOME are all unset. Repair: set SKILLS_STATE_HOME to an absolute folder, then run the command again.",
    );
  return join(base, "nathanvale-skills", "skills-cli");
}

export function skillsState(home: string): SkillsState {
  return stateAddon({ root: home, report: pendingIdentity });
}

export function realPathOf(path: string): string {
  const absolute = resolve(path);
  if (existsSync(absolute)) return realpathSync(absolute);
  const parent = dirname(absolute);
  return parent === absolute
    ? absolute
    : join(realPathOf(parent), basename(absolute));
}
