import { expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { testFolder, toolEnv } from "@repo/test-support";
import {
  agentsWorkspace,
  demoBlock,
  handWritten,
} from "./support/agents-fixture.ts";
import { whileScopeHeld } from "./support/scope-holder.ts";
import {
  envelopeOf,
  runProcess,
  runSkills,
  skillsCli,
} from "./support/skills-process.ts";

setDefaultTimeout(120_000);

type Agents = { readonly root: string; readonly stateHome: string };

function withAgents(run: (agents: Agents) => void | Promise<void>) {
  return async () => {
    const root = realpathSync(agentsWorkspace());
    const stateHome = join(testFolder("agents-state-"), "state");
    try {
      await run({ root, stateHome });
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(join(stateHome, ".."), { recursive: true, force: true });
    }
  };
}

function agentsPlain({ root, stateHome }: Agents, ...args: string[]) {
  return runSkills(
    ["agents", ...args, "--root", root],
    toolEnv({ SKILLS_STATE_HOME: stateHome }),
  );
}

function agents(fixture: Agents, verb: string, ...extra: string[]) {
  const ran = agentsPlain(fixture, verb, ...extra, "--json");
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

function pending({ stateHome }: Agents) {
  return envelopeOf(
    runSkills(["pending", "--json"], toolEnv({ SKILLS_STATE_HOME: stateHome })),
  );
}

const demoAgents = (root: string) => join(root, "pkgs", "demo", "AGENTS.md");

test(
  "check refuses a package AGENTS.md with no block, sync appends the block after the hand-written lines, then check passes and the root and block-less packages are untouched",
  withAgents((fixture) => {
    expect(agentsPlain(fixture, "check")).toEqual({
      exitCode: 3,
      stdout: "",
      stderr:
        "skills: Stale or missing package-facts block: pkgs/demo/AGENTS.md (missing). Repair: run bun run agents:sync, then commit the AGENTS.md files it rewrote. [DOMAIN_AGENTS_BLOCK_STALE]\n",
    });
    expect(agents(fixture, "sync")).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          commandIdentity: "skills.agents.sync",
          causeCode: "SUCCESS_COMPLETED",
          effects: { completed: ["agents.package-facts", "agents.staged"] },
          data: { rewritten: ["pkgs/demo/AGENTS.md"], staged: [] },
        },
      },
    });
    expect(readFileSync(demoAgents(fixture.root), "utf8")).toBe(
      `${handWritten}\n${demoBlock}\n`,
    );
    expect(agents(fixture, "check")).toMatchObject({
      exitCode: 0,
      envelope: { result: { data: { checked: ["pkgs/demo/AGENTS.md"] } } },
    });
    expect({
      root: readFileSync(join(fixture.root, "AGENTS.md"), "utf8"),
      lib: existsSync(join(fixture.root, "pkgs", "lib", "AGENTS.md")),
    }).toEqual({ root: "# Root instructions\n", lib: false });
    expect(agents(fixture, "sync")).toMatchObject({
      exitCode: 0,
      envelope: { result: { data: { rewritten: [] } } },
    });
  }),
);

test(
  "a renamed package script makes check refuse the stale block, and sync rewrites only inside the markers",
  withAgents((fixture) => {
    agents(fixture, "sync");
    const manifest = join(fixture.root, "pkgs", "demo", "package.json");
    writeFileSync(
      manifest,
      readFileSync(manifest, "utf8").replace('"test":', '"test:unit":'),
    );
    const stale = agentsPlain(fixture, "check");
    expect(stale.exitCode).toBe(3);
    expect(stale.stderr).toContain("pkgs/demo/AGENTS.md (stale)");
    expect(agents(fixture, "sync")).toMatchObject({ exitCode: 0 });
    expect(readFileSync(demoAgents(fixture.root), "utf8")).toBe(
      `${handWritten}\n${demoBlock.replace("- Test script: `test-run tests`", "- Test script: none")}\n`,
    );
    expect(agents(fixture, "check")).toMatchObject({ exitCode: 0 });
  }),
);

const brokenArrangements = [
  [
    "a BEGIN marker has no END",
    (block: string) => block.split("\n").slice(0, -1).join("\n"),
  ],
  [
    "an END marker has no BEGIN",
    (block: string) => block.split("\n").slice(1).join("\n"),
  ],
  [
    "a marker line appears more than once",
    (block: string) => `${block}\n${block}`,
  ],
  [
    "the END marker comes before BEGIN",
    (block: string) => {
      const lines = block.split("\n");
      return [lines.at(-1), ...lines.slice(1, -1), lines[0]].join("\n");
    },
  ],
] as const;

test(
  "check and sync both refuse an AGENTS.md that is a symlink, and sync never writes through it",
  withAgents((fixture) => {
    const outside = testFolder("agents-outside-");
    try {
      const victim = join(outside, "victim.md");
      writeFileSync(victim, `${handWritten}\n`);
      rmSync(demoAgents(fixture.root));
      symlinkSync(victim, demoAgents(fixture.root));
      for (const verb of ["check", "sync"]) {
        const ran = agentsPlain(fixture, verb);
        expect(ran.exitCode).toBe(3);
        expect(ran.stderr).toContain("pkgs/demo/AGENTS.md (is a symlink");
        expect(ran.stderr).toEndWith("[DOMAIN_AGENTS_BLOCK_BROKEN]\n");
      }
      expect(readFileSync(victim, "utf8")).toBe(`${handWritten}\n`);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  }),
);

test.each(brokenArrangements)(
  "check and sync both refuse a block where %s, and sync leaves the file byte for byte",
  (reason, arrange) =>
    withAgents((fixture) => {
      const broken = `${handWritten}\n${arrange(demoBlock)}\n`;
      writeFileSync(demoAgents(fixture.root), broken);
      for (const verb of ["check", "sync"]) {
        const ran = agentsPlain(fixture, verb);
        expect(ran.exitCode).toBe(3);
        expect(ran.stderr).toContain(`pkgs/demo/AGENTS.md (${reason})`);
        expect(ran.stderr).toContain(
          "Repair: edit the named AGENTS.md by hand",
        );
        expect(ran.stderr).toEndWith("[DOMAIN_AGENTS_BLOCK_BROKEN]\n");
      }
      expect(readFileSync(demoAgents(fixture.root), "utf8")).toBe(broken);
    })(),
);

test(
  "an AGENTS.md whose rewrite does not read back fails unconfirmed, is listed by pending, and blocks the next sync as unresolved",
  withAgents((fixture) => {
    chmodSync(demoAgents(fixture.root), 0o444);
    expect(agents(fixture, "sync")).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_AGENTS_UNCONFIRMED",
          transactionState: "unknown",
        },
      },
    });
    expect(pending(fixture)).toMatchObject({
      result: {
        data: {
          unfinished: [
            {
              commandIdentity: "skills.agents.sync",
              effects: ["agents.package-facts", "agents.staged"],
              scope: [`agents-file ${demoAgents(fixture.root)}`],
            },
          ],
        },
      },
    });
    expect(agents(fixture, "sync")).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_AGENTS_UNRESOLVED" } },
    });
  }),
);

test(
  "a sync of files another sync holds is refused as held",
  withAgents(async (fixture) => {
    const held = await whileScopeHeld(
      fixture.stateHome,
      "agents-file",
      demoAgents(fixture.root),
      () => agents(fixture, "sync"),
    );
    expect(held).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_AGENTS_HELD" } },
    });
  }),
);

test(
  "a state folder that is a file refuses the sync as unavailable and rewrites nothing",
  withAgents((fixture) => {
    mkdirSync(join(fixture.stateHome, ".."), { recursive: true });
    writeFileSync(fixture.stateHome, "not a folder\n");
    expect(agents(fixture, "sync")).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_AGENTS_UNAVAILABLE" } },
    });
    expect(readFileSync(demoAgents(fixture.root), "utf8")).toBe(handWritten);
  }),
);

function git(root: string, ...args: string[]) {
  return runProcess(
    [
      "git",
      "-C",
      root,
      "-c",
      "user.name=fixture",
      "-c",
      "user.email=fixture@example.com",
      ...args,
    ],
    toolEnv(),
  );
}

function stagedPaths(root: string): string[] {
  return git(root, "diff", "--cached", "--name-only")
    .stdout.split("\n")
    .filter((line) => line !== "");
}

function committedWorkspace(fixture: Agents): void {
  git(fixture.root, "init", "--quiet", "--initial-branch=main");
  git(
    fixture.root,
    "add",
    "--",
    "AGENTS.md",
    "package.json",
    "turbo.json",
    "pkgs",
  );
  git(fixture.root, "commit", "--quiet", "--message=fixture");
}

test(
  "sync --stage stages exactly the AGENTS.md files it rewrote, as its own recorded effect, and leaves other unstaged work alone",
  withAgents((fixture) => {
    committedWorkspace(fixture);
    const manifest = join(fixture.root, "pkgs", "demo", "package.json");
    writeFileSync(
      manifest,
      readFileSync(manifest, "utf8").replace('"test":', '"test:unit":'),
    );
    git(fixture.root, "add", "--", "pkgs/demo/package.json");
    writeFileSync(join(fixture.root, "AGENTS.md"), "# Root, edited by hand\n");
    expect(agents(fixture, "sync", "--stage")).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          causeCode: "SUCCESS_COMPLETED",
          effects: { completed: ["agents.package-facts", "agents.staged"] },
          data: {
            rewritten: ["pkgs/demo/AGENTS.md"],
            staged: ["pkgs/demo/AGENTS.md"],
          },
        },
      },
    });
    expect(stagedPaths(fixture.root)).toEqual([
      "pkgs/demo/AGENTS.md",
      "pkgs/demo/package.json",
    ]);
    expect(agents(fixture, "sync", "--stage")).toMatchObject({
      exitCode: 0,
      envelope: { result: { data: { rewritten: [], staged: [] } } },
    });
  }),
);

test(
  "sync without --stage stages nothing",
  withAgents((fixture) => {
    committedWorkspace(fixture);
    expect(agents(fixture, "sync")).toMatchObject({
      exitCode: 0,
      envelope: {
        result: { data: { rewritten: ["pkgs/demo/AGENTS.md"], staged: [] } },
      },
    });
    expect(stagedPaths(fixture.root)).toEqual([]);
  }),
);

test(
  "sync --stage outside a git repository rewrites the block, then fails unconfirmed because nothing could be staged",
  withAgents((fixture) => {
    expect(agents(fixture, "sync", "--stage")).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_AGENTS_UNCONFIRMED",
          effects: {
            completed: ["agents.package-facts"],
            uncertain: ["agents.staged"],
          },
        },
      },
    });
  }),
);

test(
  "sync --stage refuses before any rewrite when git is not on PATH",
  withAgents((fixture) => {
    const ran = runProcess(
      [
        process.execPath,
        skillsCli,
        "agents",
        "sync",
        "--stage",
        "--root",
        fixture.root,
        "--json",
      ],
      toolEnv({ SKILLS_STATE_HOME: fixture.stateHome, PATH: "" }),
    );
    expect(ran.exitCode).toBe(3);
    expect(envelopeOf(ran)).toMatchObject({
      message:
        "git is not on PATH, so --stage cannot stage the rewritten files. Repair: install git so it is on PATH, or run bun run agents:sync without --stage.",
      result: { causeCode: "DOMAIN_PROGRAM_MISSING" },
    });
    expect(readFileSync(demoAgents(fixture.root), "utf8")).toBe(handWritten);
  }),
);
