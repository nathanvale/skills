import { expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { testFolder, toolEnv } from "@repo/test-support";
import { whileScopeHeld } from "./support/scope-holder.ts";
import { envelopeOf, runSkills } from "./support/skills-process.ts";
import { turboFixture, writeFixturePackage } from "./support/turbo-fixture.ts";

setDefaultTimeout(300_000);

type Prune = {
  readonly root: string;
  readonly stateHome: string;
  readonly outDir: string;
};

function withPrune(run: (prune: Prune) => void | Promise<void>) {
  return async () => {
    const root = realpathSync(turboFixture("prune-", "echo passing"));
    writeFixturePackage(root, { name: "other", scripts: {} });
    const stateHome = join(testFolder("prune-state-"), "state");
    try {
      await run({ root, stateHome, outDir: join(root, "out") });
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(join(stateHome, ".."), { recursive: true, force: true });
    }
  };
}

function prunePlain(
  { root, stateHome }: Prune,
  target: string,
  ...extra: string[]
) {
  return runSkills(
    ["prune", target, "--out-dir=out", "--root", root, ...extra],
    toolEnv({ SKILLS_STATE_HOME: stateHome }),
  );
}

function prune(fixture: Prune, target: string) {
  const ran = prunePlain(fixture, target, "--json");
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

function fakeTurbo(root: string, body: string): void {
  const turbo = join(root, "node_modules", ".bin", "turbo");
  rmSync(turbo);
  writeFileSync(turbo, `#!/bin/sh\n${body}\n`);
  chmodSync(turbo, 0o755);
}

test(
  "prune writes the named package and the pruned root package.json into a new out-dir",
  withPrune((fixture) => {
    expect(prune(fixture, "fixture")).toMatchObject({
      exitCode: 0,
      envelope: {
        result: {
          commandIdentity: "skills.prune",
          causeCode: "SUCCESS_COMPLETED",
          effects: { completed: ["prune.output"] },
          data: { package: "fixture", outDir: fixture.outDir },
        },
      },
    });
    expect({
      rootManifest: readFileSync(
        join(fixture.outDir, "package.json"),
        "utf8",
      ).includes('"name": "turbo-fixture"'),
      kept: existsSync(join(fixture.outDir, "pkgs", "fixture", "package.json")),
      dropped: existsSync(join(fixture.outDir, "pkgs", "other")),
    }).toEqual({ rootManifest: true, kept: true, dropped: false });
  }),
);

test(
  "prune refuses a package name no workspace package has, naming the known ones and a repair",
  withPrune((fixture) => {
    expect(prunePlain(fixture, "@repo/missing")).toEqual({
      exitCode: 3,
      stdout: "",
      stderr:
        "skills: No workspace package is named @repo/missing; known: fixture, other. Repair: name one of those packages, then prune again. [DOMAIN_PRUNE_PACKAGE_UNKNOWN]\n",
    });
    expect(existsSync(fixture.outDir)).toBe(false);
  }),
);

test(
  "prune refuses an out-dir that already holds files and leaves it as it was",
  withPrune((fixture) => {
    mkdirSync(fixture.outDir);
    writeFileSync(join(fixture.outDir, "keep.txt"), "mine\n");
    expect(prune(fixture, "fixture")).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_PRUNE_OUT_DIR_NOT_EMPTY" } },
    });
    expect(readFileSync(join(fixture.outDir, "keep.txt"), "utf8")).toBe(
      "mine\n",
    );
  }),
);

test(
  "prune refuses when the repository has no turbo binary",
  withPrune((fixture) => {
    rmSync(join(fixture.root, "node_modules", ".bin", "turbo"));
    expect(prune(fixture, "fixture")).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_PROGRAM_MISSING" } },
    });
  }),
);

test(
  "a turbo prune that exits non-zero fails with a handoff and leaves nothing pending",
  withPrune((fixture) => {
    fakeTurbo(fixture.root, "echo prune broke 1>&2; exit 1");
    const failed = prune(fixture, "fixture");
    expect(Reflect.get(Object(failed.envelope), "message")).toContain(
      "prune broke",
    );
    expect(failed).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_PRUNE_FAILED",
          transactionState: "completed",
          handoff: { owner: "human" },
        },
      },
    });
    expect(
      runSkills(
        ["pending", "--json"],
        toolEnv({ SKILLS_STATE_HOME: fixture.stateHome }),
      ).stdout,
    ).toContain('"unfinished":[]');
  }),
);

test(
  "a turbo prune that exits 0 without the pruned package.json is unconfirmed, listed by pending, and blocks that out-dir as unresolved",
  withPrune((fixture) => {
    fakeTurbo(fixture.root, "exit 0");
    expect(prune(fixture, "fixture")).toMatchObject({
      exitCode: 3,
      envelope: {
        result: {
          causeCode: "DOMAIN_PRUNE_UNCONFIRMED",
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
              commandIdentity: "skills.prune",
              effects: ["prune.output"],
              scope: [`out-dir ${fixture.outDir}`],
            },
          ],
        },
      },
    });
    expect(prune(fixture, "fixture")).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_PRUNE_UNRESOLVED" } },
    });
  }),
);

test(
  "a prune into an out-dir another prune holds is refused as held",
  withPrune(async (fixture) => {
    const held = await whileScopeHeld(
      fixture.stateHome,
      "out-dir",
      fixture.outDir,
      () => prune(fixture, "fixture"),
    );
    expect(held).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_PRUNE_HELD" } },
    });
  }),
);

test(
  "a state folder that is a file refuses the prune as unavailable",
  withPrune((fixture) => {
    mkdirSync(join(fixture.stateHome, ".."), { recursive: true });
    writeFileSync(fixture.stateHome, "not a folder\n");
    expect(prune(fixture, "fixture")).toMatchObject({
      exitCode: 3,
      envelope: { result: { causeCode: "DOMAIN_PRUNE_UNAVAILABLE" } },
    });
  }),
);
