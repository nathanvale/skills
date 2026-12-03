import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";

type Fixture = {
  readonly session?: string | null;
  readonly rule?: string;
  readonly gap?: string;
};

export function record(fixture: Fixture, skill = "test-design"): string {
  const rule = fixture.rule ?? "row.races";
  return `${JSON.stringify({
    format: 1,
    time: "2026-12-03T09:33:00.000Z",
    session:
      fixture.session === null
        ? { kind: "unknown" }
        : { kind: "known", id: fixture.session ?? "s1" },
    skill,
    mode: "review",
    taskKind: "other",
    rulesUsed: [rule],
    filesOpened: ["SKILL.md"],
    outcome: {
      kind: "gap",
      gap: { kind: fixture.gap ?? "not-reached", rule },
    },
    pushback: "none",
    repository: { kind: "known", id: "example/widgets" },
    note: "Fixture.",
  })}\n`;
}

export function plant(
  state: string,
  skill: string,
  files: Readonly<Record<string, string>>,
): void {
  const folder = join(state, skill, "records");
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(folder, name), text);
}

export function inState<T>(run: (state: string) => T): T {
  const state = testFolder("retro-state-");
  try {
    return run(state);
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}
