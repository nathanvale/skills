import { expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder, toolEnv } from "@repo/test-support";
import { runSkills } from "./support/skills-process.ts";

function withFolder(run: (folder: string) => void): void {
  const folder = testFolder("pending-");
  try {
    run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test("pending reports no unfinished change before the state folder exists, and does not create it", () => {
  withFolder((folder) => {
    const stateHome = join(folder, "state");
    const ran = runSkills(
      ["pending"],
      toolEnv({ SKILLS_STATE_HOME: stateHome }),
    );
    expect(ran).toEqual({
      exitCode: 0,
      stdout: `0 unfinished changes in ${stateHome}.\n{\n  "unfinished": []\n}\n`,
      stderr: "",
    });
    expect(existsSync(stateHome)).toBe(false);
  });
});

test("without SKILLS_STATE_HOME the state folder is nathanvale-skills/skills-cli under XDG_STATE_HOME", () => {
  withFolder((folder) => {
    const env = toolEnv({ XDG_STATE_HOME: folder });
    delete env.SKILLS_STATE_HOME;
    expect(runSkills(["pending"], env).stdout).toStartWith(
      `0 unfinished changes in ${join(folder, "nathanvale-skills", "skills-cli")}.\n`,
    );
  });
});

test("pending refuses a corrupt state folder with a repair", () => {
  withFolder((folder) => {
    const stateHome = join(folder, "state");
    mkdirSync(stateHome);
    writeFileSync(join(stateHome, "format"), "not a journal\n");
    expect(
      runSkills(["pending"], toolEnv({ SKILLS_STATE_HOME: stateHome })),
    ).toEqual({
      exitCode: 3,
      stdout: "",
      stderr: `skills: The state folder ${stateHome} is corrupt. Repair: check its permissions and contents, then run pending again. [DOMAIN_PRECONDITION_UNMET]\n`,
    });
  });
});
