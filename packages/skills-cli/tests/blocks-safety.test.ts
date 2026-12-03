import { expect, setDefaultTimeout, test } from "bun:test";
import {
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { contractFor, runInProcess } from "agent-cli-kernel";
import { testFolder, toolEnv } from "@repo/test-support";
import { blocksSyncCommand } from "../src/blocks/sync.ts";
import { pendingCommand } from "../src/pending/pending.ts";
import { repositoryCauses } from "../src/shared/repository-causes.ts";
import { skillsState } from "../src/shared/state.ts";
import {
  blocksWorkspace,
  oneSkillPath,
  twoGreeting,
  twoGreetingPath,
} from "./support/blocks-fixture.ts";
import { runSkills } from "./support/skills-process.ts";

setDefaultTimeout(120_000);

type SafetyFixture = { readonly root: string; readonly stateHome: string };

function withSafetyFixture(
  run: (fixture: SafetyFixture) => void | Promise<void>,
) {
  return async () => {
    const root = realpathSync(blocksWorkspace());
    const stateHome = join(testFolder("blocks-safety-state-"), "state");
    try {
      await run({ root, stateHome });
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(join(stateHome, ".."), { recursive: true, force: true });
    }
  };
}

function runPlain({ root, stateHome }: SafetyFixture, verb: string) {
  return runSkills(
    ["blocks", verb, "--root", root],
    toolEnv({ SKILLS_STATE_HOME: stateHome }),
  );
}

async function runSyncAfterMutation(
  fixture: SafetyFixture,
  mutate: () => void,
) {
  const source = join(fixture.root, "skills", "marked-blocks", "greeting.md");
  writeFileSync(
    source,
    readFileSync(source, "utf8").replace("Say hello", "Wave"),
  );
  const realState = skillsState(fixture.stateHome);
  const mutatedState: typeof realState = {
    ...realState,
    transaction: (capability, declaration, work) => {
      mutate();
      return realState.transaction(capability, declaration, work);
    },
  };
  const contract = contractFor({
    cli: "skills",
    causes: repositoryCauses,
    commands: [
      blocksSyncCommand(mutatedState),
      pendingCommand(mutatedState, fixture.stateHome),
    ],
    state: mutatedState.descriptor,
    installedAddons: ["state"],
  });
  return runInProcess(contract, {
    emergencyRecord: mutatedState.emergencyRecord,
  })(["blocks", "sync", "--root", fixture.root, "--json"]);
}

test(
  "check and sync both refuse a copy that is a symlink, and sync never writes through it",
  withSafetyFixture((fixture) => {
    const outside = testFolder("blocks-outside-");
    try {
      const victim = join(outside, "victim.md");
      const drifted = twoGreeting.replace("Say hello", "Say hi");
      writeFileSync(victim, drifted);
      rmSync(join(fixture.root, twoGreetingPath));
      symlinkSync(victim, join(fixture.root, twoGreetingPath));
      for (const verb of ["check", "sync"]) {
        const ran = runPlain(fixture, verb);
        expect(ran.exitCode).toBe(3);
        expect(ran.stderr).toContain(
          `${twoGreetingPath} (greeting: is missing, a symlink or not a regular file)`,
        );
        expect(ran.stderr).toEndWith("[DOMAIN_BLOCKS_BROKEN]\n");
      }
      expect(readFileSync(victim, "utf8")).toBe(drifted);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  }),
);

test(
  "check and sync both refuse a copy inside a symlinked parent folder, and sync never writes outside the root",
  withSafetyFixture((fixture) => {
    const outside = testFolder("blocks-outside-parent-");
    try {
      const victim = join(outside, "greeting.md");
      const drifted = twoGreeting.replace("Say hello", "Say hi");
      writeFileSync(victim, drifted);
      const parent = join(fixture.root, "skills", "demo", "two");
      rmSync(parent, { recursive: true, force: true });
      symlinkSync(outside, parent);
      for (const verb of ["check", "sync"]) {
        const ran = runPlain(fixture, verb);
        expect(ran.exitCode).toBe(3);
        expect(ran.stderr).toContain(
          `${twoGreetingPath} (greeting: is missing, a symlink or not a regular file)`,
        );
        expect(ran.stderr).toEndWith("[DOMAIN_BLOCKS_BROKEN]\n");
      }
      expect(readFileSync(victim, "utf8")).toBe(drifted);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  }),
);

test(
  "check and sync both refuse a copy whose block marker ranges overlap, and sync rewrites nothing",
  withSafetyFixture((fixture) => {
    const nested = [
      "<!-- BEGIN:skills-blocks-greeting -->",
      "",
      "<!-- BEGIN:skills-blocks-farewell -->",
      "",
      "Farewell is done when you say goodbye.",
      "",
      "<!-- END:skills-blocks-farewell -->",
      "",
      "<!-- END:skills-blocks-greeting -->",
      "",
    ].join("\n");
    writeFileSync(join(fixture.root, oneSkillPath), nested);
    for (const verb of ["check", "sync"]) {
      const ran = runPlain(fixture, verb);
      expect(ran.exitCode).toBe(3);
      expect(ran.stderr).toContain("overlap");
      expect(ran.stderr).toEndWith("[DOMAIN_BLOCKS_BROKEN]\n");
    }
    expect(readFileSync(join(fixture.root, oneSkillPath), "utf8")).toBe(nested);
  }),
);

test(
  "a copy whose parent folder becomes a symlink after planning is never written outside the root and fails unconfirmed",
  withSafetyFixture(async (fixture) => {
    const outside = testFolder("blocks-outside-swap-");
    try {
      const victim = join(outside, "greeting.md");
      writeFileSync(victim, twoGreeting);
      const parent = join(fixture.root, "skills", "demo", "two");
      const ran = await runSyncAfterMutation(fixture, () => {
        rmSync(parent, { recursive: true, force: true });
        symlinkSync(outside, parent);
      });
      expect(ran.kind).toBe("envelope");
      if (ran.kind !== "envelope") return;
      expect(ran.envelope.result).toMatchObject({
        causeCode: "DOMAIN_BLOCKS_UNCONFIRMED",
        transactionState: "unknown",
      });
      expect(readFileSync(victim, "utf8")).toBe(twoGreeting);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  }),
);

test(
  "a copy edited after planning is never overwritten by sync and fails unconfirmed",
  withSafetyFixture(async (fixture) => {
    const target = join(fixture.root, twoGreetingPath);
    const edited = `# Concurrent edit\n\n${twoGreeting}`;
    const ran = await runSyncAfterMutation(fixture, () => {
      writeFileSync(target, edited);
    });
    expect(ran.kind).toBe("envelope");
    if (ran.kind !== "envelope") return;
    expect(ran.envelope.result).toMatchObject({
      causeCode: "DOMAIN_BLOCKS_UNCONFIRMED",
      transactionState: "unknown",
    });
    expect(readFileSync(target, "utf8")).toBe(edited);
  }),
);
