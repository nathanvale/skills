import { expect, setDefaultTimeout, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  recordingSkillFolders,
  repositoryRoot,
  testFolder,
  toolEnv,
} from "@repo/test-support";
import {
  blocksWorkspace,
  oneSkillPath,
  twoGreetingPath,
} from "./support/blocks-fixture.ts";
import {
  lessonSkillFolders,
  sharedBlockSkillFolders,
} from "./support/promoted-catalog.ts";
import { envelopeOf, runSkills } from "./support/skills-process.ts";

setDefaultTimeout(120_000);

type Blocks = { readonly root: string; readonly stateHome: string };

function withBlocks(run: (blocks: Blocks) => void | Promise<void>) {
  return async () => {
    const root = realpathSync(blocksWorkspace());
    const stateHome = join(testFolder("blocks-state-"), "state");
    try {
      await run({ root, stateHome });
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(join(stateHome, ".."), { recursive: true, force: true });
    }
  };
}

function blocksPlain({ root, stateHome }: Blocks, verb: string) {
  return runSkills(
    ["blocks", verb, "--root", root],
    toolEnv({ SKILLS_STATE_HOME: stateHome }),
  );
}

function blocks(fixture: Blocks, verb: string) {
  const ran = runSkills(
    ["blocks", verb, "--root", fixture.root, "--json"],
    toolEnv({ SKILLS_STATE_HOME: fixture.stateHome }),
  );
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

function editSource(fixture: Blocks): void {
  const source = join(fixture.root, "skills", "marked-blocks", "greeting.md");
  writeFileSync(
    source,
    readFileSync(source, "utf8").replace("Say hello", "Wave"),
  );
}

const syncRepair =
  "Repair: run skills blocks sync (bun run blocks:sync), then commit the copies it rewrote.";

function placedBlock(place: string, text: string): string {
  return [
    `<!-- BEGIN:skills-blocks-greeting@${place} -->`,
    "",
    text,
    "",
    `<!-- END:skills-blocks-greeting@${place} -->`,
  ].join("\n");
}

test(
  "one source sits in one file once per place name, and check and sync hold every placed copy",
  withBlocks((fixture) => {
    const sources = join(fixture.root, "skills", "marked-blocks");
    const greeting =
      "Say hello, then read [notes.md](notes.md).\n\nGreeting is done when they answer.";
    const placedPath = "skills/demo/placed/SKILL.md";
    const placed = [
      "# Placed",
      "",
      "## Morning",
      "",
      placedBlock("morning", greeting),
      "",
      "## Evening",
      "",
      placedBlock("evening", greeting),
      "",
    ].join("\n");
    mkdirSync(join(fixture.root, "skills", "demo", "placed"));
    writeFileSync(join(fixture.root, placedPath), placed);
    writeFileSync(
      join(sources, "copies.json"),
      JSON.stringify({
        farewell: [oneSkillPath],
        greeting: [oneSkillPath, twoGreetingPath],
        "greeting@evening": [placedPath],
        "greeting@morning": [placedPath],
      }),
    );
    expect(blocks(fixture, "check")).toMatchObject({
      exitCode: 0,
      envelope: {
        message: "3 copies hold current Marked blocks.",
        result: { data: { blocks: 5 } },
      },
    });
    writeFileSync(
      join(fixture.root, placedPath),
      placed.replace("Say hello", "Say hi"),
    );
    expect(blocksPlain(fixture, "check").stderr).toBe(
      `skills: Marked block drift: ${placedPath} (greeting@morning). ${syncRepair} [DOMAIN_BLOCKS_DRIFT]\n`,
    );
    editSource(fixture);
    expect(blocks(fixture, "sync")).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          data: { rewritten: [oneSkillPath, placedPath, twoGreetingPath] },
        },
      },
    });
    expect(readFileSync(join(fixture.root, placedPath), "utf8")).toBe(
      placed.replaceAll("Say hello", "Wave"),
    );
  }),
);

test(
  "a place name whose source file is missing is refused as invalid sources",
  withBlocks((fixture) => {
    const sources = join(fixture.root, "skills", "marked-blocks");
    writeFileSync(
      join(sources, "copies.json"),
      JSON.stringify({
        farewell: [oneSkillPath],
        greeting: [oneSkillPath, twoGreetingPath],
        "parting@evening": [oneSkillPath],
      }),
    );
    const ran = blocksPlain(fixture, "check");
    expect(ran.exitCode).toBe(3);
    expect(ran.stderr).toContain(
      "skills/marked-blocks/copies.json (parting@evening: has no source skills/marked-blocks/parting.md)",
    );
  }),
);

type CopiesFile = Readonly<Record<string, readonly string[]>>;

function copiesOf(root: string): CopiesFile {
  const parsed: unknown = JSON.parse(
    readFileSync(join(root, "skills", "marked-blocks", "copies.json"), "utf8"),
  );
  const copies: Record<string, readonly string[]> = {};
  const entries =
    typeof parsed === "object" && parsed !== null ? Object.entries(parsed) : [];
  for (const [block, paths] of entries)
    if (Array.isArray(paths))
      copies[block] = paths.flatMap((path: unknown) =>
        typeof path === "string" ? [path] : [],
      );
  return copies;
}

function skillFolderOf(path: string): string {
  return path.split("/").slice(0, 3).join("/");
}

test("each skill that carries shared text, copied alone out of the repository, holds the full text of every block it carries", () => {
  const root = repositoryRoot();
  const copies = copiesOf(root);
  const installed = testFolder("blocks-installed-");
  try {
    const missing = Object.entries(copies).flatMap(([block, paths]) => {
      const source = readFileSync(
        join(
          root,
          "skills",
          "marked-blocks",
          `${block.split("@")[0] ?? ""}.md`,
        ),
        "utf8",
      ).replace(/\n+$/, "");
      return paths.flatMap((path) => {
        const folder = skillFolderOf(path);
        const alone = join(installed, block, folder.split("/").at(-1) ?? "");
        cpSync(join(root, folder), alone, { recursive: true });
        const copied = readFileSync(
          join(alone, path.slice(folder.length + 1)),
          "utf8",
        );
        return copied.includes(source) &&
          copied.includes(`<!-- BEGIN:skills-blocks-${block} -->`)
          ? []
          : [`${path} (${block})`];
      });
    });
    expect(missing).toEqual([]);
    expect(Object.keys(copies).toSorted()).toEqual([
      "gate-order",
      "owned-copies",
      "report",
      "report-step",
      "report-step@review",
      "report-step@steer",
      "report-step@teach",
      "review-mode",
      "steer-mode-done",
    ]);
    const lessonSkillSet: ReadonlySet<string> = new Set(lessonSkillFolders);
    const multiModeRecordingSkillFolders = recordingSkillFolders.filter(
      (folder) => lessonSkillSet.has(folder),
    );
    const singleModeRecordingSkillFolders = recordingSkillFolders.filter(
      (folder) => !lessonSkillSet.has(folder),
    );
    const reportStepModes = ["review", "steer", "teach"] as const;
    expect(copies["report-step"]).toEqual(
      singleModeRecordingSkillFolders.map((folder) => `${folder}/SKILL.md`),
    );
    for (const mode of reportStepModes) {
      expect(copies[`report-step@${mode}`]).toEqual(
        multiModeRecordingSkillFolders.map((folder) => `${folder}/SKILL.md`),
      );
    }
    expect(copies.report).toEqual(
      recordingSkillFolders.map((folder) => `${folder}/report.md`),
    );
    expect(
      Object.entries(copies)
        .filter(
          ([block]) =>
            block === "report-step" || block.startsWith("report-step@"),
        )
        .flatMap(([, paths]) => paths),
    ).toHaveLength(
      singleModeRecordingSkillFolders.length +
        multiModeRecordingSkillFolders.length * reportStepModes.length,
    );
    expect(
      [...new Set(Object.values(copies).flat().map(skillFolderOf))].toSorted(),
    ).toEqual([...sharedBlockSkillFolders]);
  } finally {
    rmSync(installed, { recursive: true, force: true });
  }
});
