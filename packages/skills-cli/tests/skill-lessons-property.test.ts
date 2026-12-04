import { expect, setDefaultTimeout, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { runInProcess } from "agent-cli-kernel";
import { repositoryRoot, testFolder } from "@repo/test-support";
import { skillsContract } from "../src/commands.ts";
import { sharedBlockSkillFolders } from "./support/promoted-catalog.ts";

setDefaultTimeout(60_000);

const bunDesignRequiredFiles = [
  "SKILL.md",
  "situations.md",
  "review-checklist.md",
  "owned-copies.md",
  "vocabulary.md",
  "gates.md",
  "sources.md",
  "lessons/README.md",
] as const;

const prosePool = [
  "- **Spawn:** pass explicit env.",
  "- **Shell:** never race `$` against a deadline.",
  "- **Files:** await `Bun.write` before exit.",
  "A line mentioning <!-- BEGIN:skills-blocks-review-mode --> inline.",
  "  <!-- END:skills-blocks-steer-mode-done --> indented.",
  "",
  "1. **Apply** every decision.",
];

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

function randomLines(random: () => number): string {
  const count = Math.floor(random() * 5) + 1;
  return Array.from(
    { length: count },
    () => prosePool[Math.floor(random() * prosePool.length)] ?? "",
  ).join("\n");
}

function blockEnvelope(blockName: string, body: string): string {
  return [
    `<!-- BEGIN:skills-blocks-${blockName} -->`,
    "",
    body.trimEnd(),
    "",
    `<!-- END:skills-blocks-${blockName} -->`,
  ].join("\n");
}

function wordCount(text: string): number {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  return trimmed.split(/\s+/).length;
}

function lineCount(text: string): number {
  return text.trimEnd().split(/\r?\n/).length;
}

function lessonLinksIn(markdown: string): string[] {
  return [...markdown.matchAll(/\(lessons\/([^)]+\.html)\)/g)]
    .map((match) => match[1] ?? "")
    .filter((item) => item !== "");
}

function tableRowsOf(markdown: string): string[][] {
  return markdown
    .split(/\r?\n/)
    .filter((line) => line.startsWith("|"))
    .slice(2)
    .map((line) =>
      line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim()),
    );
}

function urlsIn(text: string): string[] {
  return [...text.matchAll(/https:\/\/[^\s)>\]"`]+/g)]
    .map((match) => match[0].replace(/[.,;]+$/, ""))
    .map((url) => url.split("#")[0] ?? url);
}

function collectFiles(folder: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const full = join(folder, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

async function runBlocks(root: string, stateHome: string, verb: string) {
  const cli = skillsContract({ SKILLS_STATE_HOME: stateHome });
  const ran = await runInProcess(
    cli.contract,
    cli.setup,
  )(["blocks", verb, "--root", root, "--json"]);
  if (ran.kind !== "envelope") {
    throw new Error(`Expected envelope, got ${ran.kind}.`);
  }
  return ran.envelope.result;
}

test("every lesson-bearing skill meets SKILL.md budget, resolves every Lesson link, and lists every lesson in lessons/README.md", () => {
  const root = repositoryRoot();
  for (const skillFolder of sharedBlockSkillFolders) {
    const dir = join(root, skillFolder);
    const skillPath = join(dir, "SKILL.md");
    expect({ skillFolder, exists: existsSync(skillPath) }).toEqual({
      skillFolder,
      exists: true,
    });
    const skillText = readFileSync(skillPath, "utf8");
    expect(lineCount(skillText)).toBeLessThanOrEqual(100);
    expect(wordCount(skillText)).toBeLessThanOrEqual(900);

    const situationsText = readFileSync(join(dir, "situations.md"), "utf8");
    const lessonsReadme = readFileSync(
      join(dir, "lessons", "README.md"),
      "utf8",
    );
    const diskLessons = readdirSync(join(dir, "lessons"))
      .filter((name) => name.endsWith(".html"))
      .toSorted();

    expect(diskLessons.length).toBeGreaterThanOrEqual(6);
    for (const fileName of diskLessons) {
      expect({
        skillFolder,
        fileName,
        listed: lessonsReadme.includes(`(${fileName})`),
      }).toEqual({
        skillFolder,
        fileName,
        listed: true,
      });
    }

    const linkedLessons = lessonLinksIn(situationsText);
    expect(linkedLessons.length).toBeGreaterThan(0);
    for (const fileName of linkedLessons) {
      expect({
        skillFolder,
        fileName,
        exists: existsSync(join(dir, "lessons", fileName)),
        listed: lessonsReadme.includes(`(${fileName})`),
      }).toEqual({
        skillFolder,
        fileName,
        exists: true,
        listed: true,
      });
    }
  }
});

test("bun-design ships required files, 6 to 10 lessons, grounded Bun sources without books, and no em or en dashes", () => {
  const root = repositoryRoot();
  const dir = join(root, "skills", "experimental", "bun-design");
  for (const rel of bunDesignRequiredFiles) {
    expect({ rel, exists: existsSync(join(dir, rel)) }).toEqual({
      rel,
      exists: true,
    });
  }

  const diskLessons = readdirSync(join(dir, "lessons"))
    .filter((name) => name.endsWith(".html"))
    .toSorted();
  expect(diskLessons.length).toBeGreaterThanOrEqual(6);
  expect(diskLessons.length).toBeLessThanOrEqual(10);

  const sourcesText = readFileSync(join(dir, "sources.md"), "utf8");
  const knownPages = new Set(urlsIn(sourcesText));
  expect(knownPages.size).toBeGreaterThan(0);
  expect(sourcesText).not.toContain("## Books");

  const rows = tableRowsOf(readFileSync(join(dir, "situations.md"), "utf8"));
  expect(rows.length).toBeGreaterThan(15);
  for (const row of rows) {
    const sourceCell = row[2] ?? "";
    const rowUrls = urlsIn(sourceCell);
    const hasRunLabel = sourceCell.includes("Bun 1.4.4");
    const allUrlsKnown = rowUrls.every((url) => knownPages.has(url));
    expect({
      row: row[0],
      grounded: allUrlsKnown && (rowUrls.length > 0 || hasRunLabel),
    }).toEqual({
      row: row[0],
      grounded: true,
    });
  }

  const files = collectFiles(dir);
  expect(files.length).toBe(bunDesignRequiredFiles.length + diskLessons.length);
  for (const file of files) {
    const content = readFileSync(file, "utf8");
    expect({
      file,
      hasDash: content.includes("\u2014") || content.includes("\u2013"),
    }).toEqual({
      file,
      hasDash: false,
    });
  }
});

test("for 30 generated lesson-bearing skills holding four Marked blocks, blocks sync updates only the blocks and check passes", async () => {
  const random = seededRandom(20_261_203);
  const root = realpathSync(testFolder("skill-blocks-prop-"));
  const stateHome = join(testFolder("skill-blocks-prop-state-"), "state");
  const sourcesDir = join(root, "skills", "marked-blocks");
  const skillRel = "skills/experimental/demo-design/SKILL.md";
  const copiesRel = "skills/experimental/demo-design/owned-copies.md";
  const gatesRel = "skills/experimental/demo-design/gates.md";
  const steerBody = "Steer is done when checks pass.\n";
  const reviewBody = "Review is done when every line is named.\n";
  const ownedBody = "# Owned copies\n\nNever copy book text.\n";
  const gateOrderBody =
    "Choose compiler, fallow, turbo boundaries, lint, then tests.\n";

  try {
    mkdirSync(sourcesDir, { recursive: true });
    mkdirSync(join(root, "skills", "experimental", "demo-design"), {
      recursive: true,
    });
    writeFileSync(join(sourcesDir, "steer-mode-done.md"), steerBody);
    writeFileSync(join(sourcesDir, "review-mode.md"), reviewBody);
    writeFileSync(join(sourcesDir, "owned-copies.md"), ownedBody);
    writeFileSync(join(sourcesDir, "gate-order.md"), gateOrderBody);
    writeFileSync(
      join(sourcesDir, "copies.json"),
      JSON.stringify({
        "gate-order": [gatesRel],
        "owned-copies": [copiesRel],
        "review-mode": [skillRel],
        "steer-mode-done": [skillRel],
      }),
    );

    const skillPath = join(root, skillRel);
    const copiesPath = join(root, copiesRel);
    const gatesPath = join(root, gatesRel);
    const syncedSteer = blockEnvelope("steer-mode-done", steerBody);
    const syncedReview = blockEnvelope("review-mode", reviewBody);
    const syncedOwned = blockEnvelope("owned-copies", ownedBody);
    const syncedGateOrder = blockEnvelope("gate-order", gateOrderBody);

    for (let index = 0; index < 30; index += 1) {
      const top = randomLines(random);
      const mid = randomLines(random);
      const bottom = randomLines(random);
      const gatesTop = randomLines(random);
      const gatesBottom = randomLines(random);
      const staleSkill = [
        top,
        blockEnvelope("steer-mode-done", "Stale steer line."),
        mid,
        blockEnvelope("review-mode", "Stale review body."),
        bottom,
      ].join("\n\n");
      const expectedSkill = [top, syncedSteer, mid, syncedReview, bottom].join(
        "\n\n",
      );
      const staleGates = [
        gatesTop,
        blockEnvelope("gate-order", "Stale gate order."),
        gatesBottom,
      ].join("\n\n");
      const expectedGates = [gatesTop, syncedGateOrder, gatesBottom].join(
        "\n\n",
      );

      writeFileSync(skillPath, `${staleSkill}\n`);
      writeFileSync(
        copiesPath,
        `${blockEnvelope("owned-copies", "Stale owned body.")}\n`,
      );
      writeFileSync(gatesPath, `${staleGates}\n`);

      expect(await runBlocks(root, stateHome, "sync")).toMatchObject({
        causeCode: "SUCCESS_COMPLETED",
        data: { rewritten: [skillRel, gatesRel, copiesRel] },
      });
      expect(readFileSync(skillPath, "utf8")).toBe(`${expectedSkill}\n`);
      expect(readFileSync(copiesPath, "utf8")).toBe(`${syncedOwned}\n`);
      expect(readFileSync(gatesPath, "utf8")).toBe(`${expectedGates}\n`);
      expect(await runBlocks(root, stateHome, "check")).toMatchObject({
        causeCode: "SUCCESS_UNCHANGED",
      });
      expect(await runBlocks(root, stateHome, "sync")).toMatchObject({
        causeCode: "SUCCESS_COMPLETED",
        data: { rewritten: [] },
      });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(join(stateHome, ".."), { recursive: true, force: true });
  }
});
