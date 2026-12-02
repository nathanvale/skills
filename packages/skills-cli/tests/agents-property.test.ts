import { expect, test } from "bun:test";
import { readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runInProcess } from "agent-cli-kernel";
import { testFolder } from "@repo/test-support";
import { skillsContract } from "../src/commands.ts";
import { agentsWorkspace, demoBlock } from "./support/agents-fixture.ts";

const linePool = [
  "# Heading",
  "",
  "- a gotcha line",
  "Text that mentions <!-- BEGIN:agent-repo-template-package-facts --> inline.",
  "<!-- BEGIN:agent-repo-template-package-facts --> with a tail",
  "  <!-- END:agent-repo-template-package-facts -->",
  "```",
  "unicode: café, naïve",
];

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

function handText(random: () => number): string {
  const count = Math.floor(random() * 6);
  return Array.from(
    { length: count },
    () => linePool[Math.floor(random() * linePool.length)] ?? "",
  ).join("\n");
}

async function syncIn(root: string, stateHome: string) {
  const cli = skillsContract({ SKILLS_STATE_HOME: stateHome });
  const ran = await runInProcess(
    cli.contract,
    cli.setup,
  )(["agents", "sync", "--root", root, "--json"]);
  if (ran.kind !== "envelope")
    throw new Error(`Expected an envelope, got ${ran.kind}.`);
  return ran.envelope.result;
}

test("for 40 generated AGENTS.md files holding an old block, sync replaces only the block, keeps every other line, and a second sync changes nothing", async () => {
  const random = seededRandom(20_261_202);
  const root = realpathSync(agentsWorkspace());
  const stateHome = join(testFolder("agents-property-state-"), "state");
  const file = join(root, "pkgs", "demo", "AGENTS.md");
  try {
    for (let index = 0; index < 40; index += 1) {
      const before = handText(random);
      const after = handText(random);
      const oldBlock = demoBlock.replace("`zod`", "`left-pad`");
      writeFileSync(file, `${before}\n${oldBlock}\n${after}`);
      expect(await syncIn(root, stateHome)).toMatchObject({
        causeCode: "SUCCESS_COMPLETED",
        data: { rewritten: ["pkgs/demo/AGENTS.md"] },
      });
      expect(readFileSync(file, "utf8")).toBe(
        `${before}\n${demoBlock}\n${after}`,
      );
      expect(await syncIn(root, stateHome)).toMatchObject({
        causeCode: "SUCCESS_COMPLETED",
        data: { rewritten: [] },
      });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(join(stateHome, ".."), { recursive: true, force: true });
  }
});
