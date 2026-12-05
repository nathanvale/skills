import { expect } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot } from "@repo/test-support";

const lessonSkillRequiredFiles = [
  "SKILL.md",
  "situations.md",
  "review-checklist.md",
  "owned-copies.md",
  "vocabulary.md",
  "gates.md",
  "sources.md",
  "lessons/README.md",
] as const;

const reportCliPackageEntries = new Set([
  ".coverage",
  ".test-results",
  ".turbo",
  "bunfig.toml",
  "dist",
  "node_modules",
  "package.json",
  "rule-ledger.json",
  "src",
  "tests",
]);

function parseRow(line: string): string[] {
  return line
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
}

function tableOf(markdown: string): { header: string[]; rows: string[][] } {
  const lines = markdown.split(/\r?\n/).filter((line) => line.startsWith("|"));
  return {
    header: lines[0] === undefined ? [] : parseRow(lines[0]),
    rows: lines.slice(2).map(parseRow),
  };
}

function urlsIn(text: string): string[] {
  return [...text.matchAll(/https:\/\/[^\s)>\]"`]+/g)]
    .map((match) => match[0].replace(/[.,;]+$/, ""))
    .map((url) => url.split("#")[0] ?? url);
}

function collectFiles(folder: string, ignore?: ReadonlySet<string>): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (ignore?.has(entry.name)) continue;
    const full = join(folder, entry.name);
    if (entry.isDirectory()) results.push(...collectFiles(full));
    else if (entry.isFile()) results.push(full);
  }
  return results;
}

function assertNoDashes(files: readonly string[]): void {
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
}

type GroundedSkillExpectation = {
  readonly folder: string;
  readonly minKnownUrls: number;
  readonly minRows: number;
  readonly nonUrlMarkers: readonly string[];
  readonly requiredSourceMarker?: string;
  readonly hasReportCli?: boolean;
};

export function assertGroundedLessonSkill(
  spec: GroundedSkillExpectation,
): string {
  const dir = join(repositoryRoot(), spec.folder);
  const requiredFiles = spec.hasReportCli
    ? [...lessonSkillRequiredFiles, "report.md"]
    : lessonSkillRequiredFiles;
  for (const rel of requiredFiles) {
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
  expect(knownPages.size).toBeGreaterThanOrEqual(spec.minKnownUrls);
  expect(sourcesText).not.toContain("## Books");
  if (spec.requiredSourceMarker !== undefined) {
    expect(sourcesText).toContain(spec.requiredSourceMarker);
  }

  const { header, rows } = tableOf(
    readFileSync(join(dir, "situations.md"), "utf8"),
  );
  const sourceColumn = header.indexOf("Source");
  expect(sourceColumn).toBeGreaterThanOrEqual(0);
  expect(rows.length).toBeGreaterThanOrEqual(spec.minRows);
  for (const row of rows) {
    const sourceCell = row[sourceColumn] ?? "";
    const rowUrls = urlsIn(sourceCell);
    const hasMarker = spec.nonUrlMarkers.some((marker) =>
      sourceCell.includes(marker),
    );
    const allUrlsKnown = rowUrls.every((url) => knownPages.has(url));
    expect({
      row: row[0],
      grounded: allUrlsKnown && (rowUrls.length > 0 || hasMarker),
    }).toEqual({
      row: row[0],
      grounded: true,
    });
  }

  const files = collectFiles(
    dir,
    spec.hasReportCli ? reportCliPackageEntries : undefined,
  );
  expect(files.length).toBe(requiredFiles.length + diskLessons.length);
  assertNoDashes(files);
  return readFileSync(join(dir, "SKILL.md"), "utf8");
}
