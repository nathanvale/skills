import { join } from "node:path";
import { repositoryRoot } from "@repo/test-support";

export function toolEnv(): Record<string, string> {
  const env: Record<string, string> = {
    TURBO_TELEMETRY_DISABLED: "1",
    TURBO_NO_UPDATE_NOTIFIER: "1",
  };
  for (const [name, value] of Object.entries(process.env))
    if (value !== undefined && !name.startsWith("TURBO_")) env[name] = value;
  return env;
}

export function rootBin(name: string): string {
  return join(repositoryRoot(), "node_modules", ".bin", name);
}
