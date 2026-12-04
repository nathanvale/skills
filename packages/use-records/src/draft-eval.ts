import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PatternReport } from "./patterns.ts";
import { errorCode } from "./record-log.ts";

type SignatureGroup = PatternReport["patterns"][number];

export const signaturePattern =
  "^[a-z0-9]+(?:-[a-z0-9]+)*:(?:decide|check|row)\\.[a-z0-9]+(?:-[a-z0-9]+)*:(?:missing-rule|wrong-rule|unclear|not-reached)$";

type Drafted =
  | {
      readonly kind: "drafted";
      readonly folder: string;
      readonly files: readonly string[];
    }
  | { readonly kind: "pack-missing" }
  | { readonly kind: "case-exists"; readonly folder: string }
  | {
      readonly kind: "write-failed";
      readonly folder: string;
      readonly detail: string;
    };

export function isFolder(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
}

export function caseFolderPath(pack: string, signature: string): string {
  return join(pack, signature.replaceAll(":", "--"));
}

function briefOf(group: SignatureGroup): string {
  return [
    `# Eval case draft: ${group.signature}`,
    "",
    "Drafted by skills-retro from the use records below. Write the task before you run it.",
    "",
    `- Skill: ${group.skill}`,
    `- Rule: ${group.rule}`,
    `- Gap kind: ${group.gap}`,
    `- Sessions: ${String(group.sessions)}`,
    `- Repositories: ${String(group.repositories)}`,
    "",
    "## What the records say",
    "",
    ...group.records.map(
      (record) =>
        `- ${record.time}, session ${record.session ?? "unknown"}, ${record.repository ?? "unknown repository"}: ${record.note === "" ? "(no note)" : record.note}`,
    ),
    "",
    "## Task for the agent under test",
    "",
    `Write a task that needs rule ${group.rule} of ${group.skill}, in the situation the records describe, without naming the rule.`,
    "",
    "## Red and green",
    "",
    `The case must go red on the current skill and green after the fix to ${group.rule}.`,
    "",
  ].join("\n");
}

function answerKeyOf(group: SignatureGroup): string {
  return `${JSON.stringify(
    {
      format: 1,
      signature: group.signature,
      skill: group.skill,
      expected: { rule: group.rule, gap: group.gap },
      records: group.records.map((record) => record.name),
    },
    null,
    2,
  )}\n`;
}

function caseFolderName(signature: string): string {
  return signature.replaceAll(":", "--");
}

export function draftEvalCase(pack: string, group: SignatureGroup): Drafted {
  if (!isFolder(pack)) return { kind: "pack-missing" };
  const folder = join(pack, caseFolderName(group.signature));
  try {
    mkdirSync(folder);
  } catch (error) {
    return errorCode(error) === "EEXIST"
      ? { kind: "case-exists", folder }
      : { kind: "write-failed", folder, detail: errorCode(error) };
  }
  const files: readonly (readonly [string, string])[] = [
    ["answer-key.json", answerKeyOf(group)],
    ["brief.md", briefOf(group)],
  ];
  try {
    for (const [name, text] of files)
      writeFileSync(join(folder, name), text, { flag: "wx", mode: 0o644 });
  } catch (error) {
    return { kind: "write-failed", folder, detail: errorCode(error) };
  }
  return { kind: "drafted", folder, files: files.map(([name]) => name) };
}
