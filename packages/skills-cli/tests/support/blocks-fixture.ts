import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";

export const greetingBlock = [
  "<!-- BEGIN:skills-blocks-greeting -->",
  "",
  "Say hello, then read [notes.md](notes.md).",
  "",
  "Greeting is done when they answer.",
  "",
  "<!-- END:skills-blocks-greeting -->",
].join("\n");

const farewellBlock = [
  "<!-- BEGIN:skills-blocks-farewell -->",
  "",
  "Farewell is done when you say goodbye.",
  "",
  "<!-- END:skills-blocks-farewell -->",
].join("\n");

export const oneSkill = [
  "---",
  "name: one",
  "description: A fixture skill.",
  "---",
  "",
  "# One",
  "",
  "You were asked to greet.",
  "",
  greetingBlock,
  "",
  "## Leave",
  "",
  "You were asked to leave.",
  "",
  farewellBlock,
  "",
].join("\n");

export const twoGreeting = `${greetingBlock}\n`;

export const oneSkillPath = "skills/demo/one/SKILL.md";
export const twoGreetingPath = "skills/demo/two/greeting.md";

export function blocksWorkspace(): string {
  const root = testFolder("blocks-");
  const sources = join(root, "skills", "marked-blocks");
  mkdirSync(sources, { recursive: true });
  writeFileSync(
    join(sources, "copies.json"),
    JSON.stringify({
      farewell: [oneSkillPath],
      greeting: [oneSkillPath, twoGreetingPath],
    }),
  );
  writeFileSync(
    join(sources, "greeting.md"),
    "Say hello, then read [notes.md](notes.md).\n\nGreeting is done when they answer.\n",
  );
  writeFileSync(
    join(sources, "farewell.md"),
    "Farewell is done when you say goodbye.\n",
  );
  mkdirSync(join(root, "skills", "demo", "one"), { recursive: true });
  mkdirSync(join(root, "skills", "demo", "two"), { recursive: true });
  writeFileSync(join(root, oneSkillPath), oneSkill);
  writeFileSync(join(root, twoGreetingPath), twoGreeting);
  return root;
}
