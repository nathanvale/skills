import { rmSync } from "node:fs";
import { basename, join } from "node:path";
import { testFolder } from "@repo/test-support";

export const cli = join(import.meta.dir, "..", "dist", "cli.mjs");

export const identity = "test-design.report.add";

export const cleanUse = [
  "report",
  "add",
  "--mode",
  "steer",
  "--task-kind",
  "other",
  "--outcome",
  "clean",
  "--pushback",
  "none",
  "--json",
] as const;

export const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
};

export function inState<T>(run: (state: string, records: string) => T): T {
  const state = testFolder("report-transaction-");
  try {
    return run(state, join(state, "test-design", "records"));
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}

export function resultOf(envelope: unknown): Record<string, unknown> {
  const result: unknown = Reflect.get(Object(envelope), "result");
  if (typeof result !== "object" || result === null)
    throw new Error(
      `Expected an envelope with a result, got ${JSON.stringify(envelope)}. Rerun: bun run tasks test --filter=@repo/test-design`,
    );
  return Object.fromEntries(Object.entries(result));
}

export function writtenPath(envelope: unknown): string {
  const path: unknown = Reflect.get(Object(resultOf(envelope).data), "path");
  if (typeof path !== "string")
    throw new Error(
      `Expected data.path in ${JSON.stringify(envelope)}. Rerun: bun run tasks test --filter=@repo/test-design`,
    );
  return path;
}

export function recordKeyOf(path: string): string {
  return `records/test-design/${basename(path, ".json")}`;
}
