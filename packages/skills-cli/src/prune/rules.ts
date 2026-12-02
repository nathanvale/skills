function entriesOf(value: unknown): [string, unknown][] {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.entries(value)
    : [];
}

export function packageGraphConfig(rootTurboJson: unknown): string {
  const config = new Map(entriesOf(rootTurboJson));
  const flags = new Map(entriesOf(config.get("futureFlags")));
  flags.set("affectedUsingTaskInputs", false);
  config.set("futureFlags", Object.fromEntries(flags));
  return JSON.stringify(Object.fromEntries(config));
}

export function stateFolder(
  environment: Readonly<Record<string, string | undefined>>,
  xdgState: string | undefined,
  fallback: string,
): string {
  const configured = environment.SKILLS_STATE_DIR;
  if (configured !== undefined && configured.startsWith("/")) return configured;
  return xdgState === undefined
    ? fallback
    : `${xdgState}/nathanvale-skills/skills-cli`;
}
