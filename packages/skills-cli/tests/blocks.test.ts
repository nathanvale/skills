import { expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { contractFor, runInProcess } from "agent-cli-kernel";
import { repositoryRoot, testFolder, toolEnv } from "@repo/test-support";
import { blocksSyncCommand } from "../src/blocks/sync.ts";
import { pendingCommand } from "../src/pending/pending.ts";
import { repositoryCauses } from "../src/shared/repository-causes.ts";
import { skillsState } from "../src/shared/state.ts";
import {
  blocksWorkspace,
  greetingBlock,
  oneSkill,
  oneSkillPath,
  twoGreeting,
  twoGreetingPath,
} from "./support/blocks-fixture.ts";
import { sharedBlockSkillFolders } from "./support/promoted-catalog.ts";
import { whileScopeHeld } from "./support/scope-holder.ts";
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

const syncRepair =
  "Repair: run skills blocks sync (bun run blocks:sync), then commit the copies it rewrote.";

test(
  "check passes when every copy holds its source between its Block markers, and sync then rewrites nothing",
  withBlocks((fixture) => {
    expect(blocks(fixture, "check")).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          commandIdentity: "skills.blocks.check",
          causeCode: "SUCCESS_UNCHANGED",
          data: { checked: [oneSkillPath, twoGreetingPath] },
        },
      },
    });
    expect(blocks(fixture, "sync")).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          commandIdentity: "skills.blocks.sync",
          causeCode: "SUCCESS_COMPLETED",
          data: { rewritten: [] },
        },
      },
    });
    expect(readFileSync(join(fixture.root, oneSkillPath), "utf8")).toBe(
      oneSkill,
    );
  }),
);

test(
  "a hand edit inside a copy makes check fail naming the file, the block and skills blocks sync as the repair",
  withBlocks((fixture) => {
    writeFileSync(
      join(fixture.root, twoGreetingPath),
      twoGreeting.replace("Say hello", "Say hi"),
    );
    expect(blocksPlain(fixture, "check")).toEqual({
      exitCode: 3,
      stdout: "",
      stderr: `skills: Marked block drift: ${twoGreetingPath} (greeting). ${syncRepair} [DOMAIN_BLOCKS_DRIFT]\n`,
    });
  }),
);

test(
  "a drifted check with --root carries that root in its sync repair guidance",
  withBlocks((fixture) => {
    writeFileSync(
      join(fixture.root, twoGreetingPath),
      twoGreeting.replace("Say hello", "Say hi"),
    );
    expect(blocks(fixture, "check")).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_BLOCKS_DRIFT",
          next: {
            kind: "command",
            command: "skills.blocks.sync",
            args: ["--root", fixture.root],
          },
        },
      },
    });
  }),
);

test(
  "a source edit makes check fail for every copy of that block, and sync restores each copy inside its markers only",
  withBlocks((fixture) => {
    const source = join(fixture.root, "skills", "marked-blocks", "greeting.md");
    writeFileSync(
      source,
      readFileSync(source, "utf8").replace("Say hello", "Wave"),
    );
    const one = join(fixture.root, oneSkillPath);
    writeFileSync(
      one,
      readFileSync(one, "utf8").replace("# One", "# One, edited by hand"),
    );
    const stale = blocksPlain(fixture, "check");
    expect(stale.exitCode).toBe(3);
    expect(stale.stderr).toBe(
      `skills: Marked block drift: ${oneSkillPath} (greeting), ${twoGreetingPath} (greeting). ${syncRepair} [DOMAIN_BLOCKS_DRIFT]\n`,
    );
    expect(blocks(fixture, "sync")).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          causeCode: "SUCCESS_COMPLETED",
          effects: { completed: ["blocks.copies"] },
          data: { rewritten: [oneSkillPath, twoGreetingPath] },
        },
      },
    });
    expect(readFileSync(one, "utf8")).toBe(
      oneSkill
        .replace("# One", "# One, edited by hand")
        .replace("Say hello", "Wave"),
    );
    expect(readFileSync(join(fixture.root, twoGreetingPath), "utf8")).toBe(
      twoGreeting.replace("Say hello", "Wave"),
    );
    expect(blocks(fixture, "check")).toMatchObject({ exitCode: 0 });
  }),
);

const brokenArrangements = [
  [
    "a BEGIN marker has no END",
    (text: string) => text.replace("<!-- END:skills-blocks-greeting -->\n", ""),
  ],
  [
    "an END marker has no BEGIN",
    (text: string) =>
      text.replace("<!-- BEGIN:skills-blocks-greeting -->\n", ""),
  ],
  [
    "a marker line appears more than once",
    (text: string) => `${text}\n${greetingBlock}\n`,
  ],
  [
    "the END marker comes before BEGIN",
    (text: string) =>
      text
        .replace("<!-- BEGIN:skills-blocks-greeting -->", "SWAP")
        .replace(
          "<!-- END:skills-blocks-greeting -->",
          "<!-- BEGIN:skills-blocks-greeting -->",
        )
        .replace("SWAP", "<!-- END:skills-blocks-greeting -->"),
  ],
  [
    "it has no Block markers",
    (text: string) =>
      text
        .replace("<!-- BEGIN:skills-blocks-greeting -->\n", "")
        .replace("<!-- END:skills-blocks-greeting -->\n", ""),
  ],
] as const;

test.each(brokenArrangements)(
  "check and sync both refuse a copy where %s, naming the file and block, and sync leaves every copy byte for byte",
  (reason, arrange) =>
    withBlocks((fixture) => {
      const broken = arrange(twoGreeting);
      writeFileSync(join(fixture.root, twoGreetingPath), broken);
      const one = join(fixture.root, oneSkillPath);
      writeFileSync(one, oneSkill.replace("Say hello", "Say hi"));
      for (const verb of ["check", "sync"]) {
        const ran = blocksPlain(fixture, verb);
        expect(ran.exitCode).toBe(3);
        expect(ran.stderr).toContain(
          `${twoGreetingPath} (greeting: ${reason})`,
        );
        expect(ran.stderr).toContain(
          "Repair: edit the named file by hand so it holds exactly one BEGIN marker line followed by one END marker line for the block, then run skills blocks sync (bun run blocks:sync).",
        );
        expect(ran.stderr).toEndWith("[DOMAIN_BLOCKS_BROKEN]\n");
      }
      expect(readFileSync(join(fixture.root, twoGreetingPath), "utf8")).toBe(
        broken,
      );
      expect(readFileSync(one, "utf8")).toBe(
        oneSkill.replace("Say hello", "Say hi"),
      );
    })(),
);

test(
  "a block named in copies.json without a source file, or a source no copies.json entry names, is refused as invalid sources",
  withBlocks((fixture) => {
    const sources = join(fixture.root, "skills", "marked-blocks");
    rmSync(join(sources, "farewell.md"));
    writeFileSync(join(sources, "stray.md"), "Nobody copies this.\n");
    const ran = blocksPlain(fixture, "check");
    expect(ran.exitCode).toBe(3);
    expect(ran.stderr).toContain(
      "skills/marked-blocks/copies.json (farewell: has no source skills/marked-blocks/farewell.md)",
    );
    expect(ran.stderr).toContain(
      "skills/marked-blocks/stray.md (stray: no copies.json entry names it)",
    );
    expect(ran.stderr).toEndWith("[DOMAIN_BLOCKS_SOURCES_INVALID]\n");
  }),
);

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

const invalidSources = [
  [
    "is a directory",
    (source: string) => {
      rmSync(source);
      mkdirSync(source);
    },
    () => {},
  ],
  [
    "cannot be read",
    (source: string) => {
      chmodSync(source, 0o000);
    },
    (source: string) => {
      chmodSync(source, 0o644);
    },
  ],
] as const;

test.each(invalidSources)(
  "a source file that %s is refused as invalid sources by check and sync, and sync rewrites nothing",
  (_label, breakSource, restoreSource) =>
    withBlocks((fixture) => {
      const source = join(
        fixture.root,
        "skills",
        "marked-blocks",
        "greeting.md",
      );
      const staleOne = oneSkill.replace("Say hello", "Say hi");
      writeFileSync(join(fixture.root, oneSkillPath), staleOne);
      breakSource(source);
      try {
        for (const verb of ["check", "sync"]) {
          const ran = blocksPlain(fixture, verb);
          expect(ran.exitCode).toBe(3);
          expect(ran.stderr).toContain("skills/marked-blocks/greeting.md");
          expect(ran.stderr).toEndWith("[DOMAIN_BLOCKS_SOURCES_INVALID]\n");
        }
        expect(readFileSync(join(fixture.root, oneSkillPath), "utf8")).toBe(
          staleOne,
        );
      } finally {
        restoreSource(source);
      }
    })(),
);

test(
  "a copy deleted after planning is never recreated by sync and fails unconfirmed",
  withBlocks(async (fixture) => {
    editSource(fixture);
    const target = join(fixture.root, twoGreetingPath);
    const realState = skillsState(fixture.stateHome);
    const deletingState: typeof realState = {
      ...realState,
      transaction: (capability, declaration, work) => {
        rmSync(target);
        return realState.transaction(capability, declaration, work);
      },
    };
    const contract = contractFor({
      cli: "skills",
      causes: repositoryCauses,
      commands: [
        blocksSyncCommand(deletingState),
        pendingCommand(deletingState, fixture.stateHome),
      ],
      state: deletingState.descriptor,
      installedAddons: ["state"],
    });
    const ran = await runInProcess(contract, {
      emergencyRecord: deletingState.emergencyRecord,
    })(["blocks", "sync", "--root", fixture.root, "--json"]);
    expect(ran.kind).toBe("envelope");
    if (ran.kind !== "envelope") return;
    expect(ran.envelope.result).toMatchObject({
      causeCode: "DOMAIN_BLOCKS_UNCONFIRMED",
      transactionState: "unknown",
    });
    expect(existsSync(target)).toBe(false);
  }),
);

function editSource(fixture: Blocks): void {
  const source = join(fixture.root, "skills", "marked-blocks", "greeting.md");
  writeFileSync(
    source,
    readFileSync(source, "utf8").replace("Say hello", "Wave"),
  );
}

test(
  "a copy whose rewrite does not read back fails unconfirmed, is listed by pending, and blocks the next sync as unresolved",
  withBlocks((fixture) => {
    editSource(fixture);
    chmodSync(join(fixture.root, twoGreetingPath), 0o444);
    expect(blocks(fixture, "sync")).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_BLOCKS_UNCONFIRMED",
          transactionState: "unknown",
        },
      },
    });
    expect(
      envelopeOf(
        runSkills(
          ["pending", "--json"],
          toolEnv({ SKILLS_STATE_HOME: fixture.stateHome }),
        ),
      ),
    ).toMatchObject({
      result: {
        data: {
          unfinished: [
            {
              commandIdentity: "skills.blocks.sync",
              effects: ["blocks.copies"],
            },
          ],
        },
      },
    });
    expect(blocks(fixture, "sync")).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_BLOCKS_UNRESOLVED" } },
    });
  }),
);

test(
  "a sync of copies another sync holds is refused as held",
  withBlocks(async (fixture) => {
    const held = await whileScopeHeld(
      fixture.stateHome,
      "blocks-file",
      join(fixture.root, oneSkillPath),
      () => blocks(fixture, "sync"),
    );
    expect(held).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_BLOCKS_HELD" } },
    });
  }),
);

test(
  "a state folder that is a file refuses the sync as unavailable and rewrites nothing",
  withBlocks((fixture) => {
    editSource(fixture);
    mkdirSync(join(fixture.stateHome, ".."), { recursive: true });
    writeFileSync(fixture.stateHome, "not a folder\n");
    expect(blocks(fixture, "sync")).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_BLOCKS_UNAVAILABLE" } },
    });
    expect(readFileSync(join(fixture.root, twoGreetingPath), "utf8")).toBe(
      twoGreeting,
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
      "owned-copies",
      "report",
      "report-step@review",
      "report-step@steer",
      "report-step@teach",
      "review-mode",
      "steer-mode-done",
    ]);
    expect(
      Object.entries(copies)
        .filter(([block]) => block.startsWith("report-step@"))
        .flatMap(([, paths]) => paths),
    ).toHaveLength(9);
    expect(
      [...new Set(Object.values(copies).flat().map(skillFolderOf))].toSorted(),
    ).toEqual([...sharedBlockSkillFolders]);
  } finally {
    rmSync(installed, { recursive: true, force: true });
  }
});
