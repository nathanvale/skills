import { recordsFolder } from "./cli-words.ts";
import type { Host } from "./host.ts";
import { discoverInstalledSkills, withNoneSkill } from "./installed-skills.ts";
import { recordLog } from "./record-log.ts";
import type { UseRecord } from "./use-record.ts";
import {
  formatUseRecord,
  parseUseRecord,
  recordMaxBytes,
} from "./use-record.ts";

export type RetroDefinition =
  | { readonly skills: readonly string[]; readonly skillsRoot?: undefined }
  | { readonly skills?: undefined; readonly skillsRoot: string | null };

export function resolveSuiteSkills(
  definition: RetroDefinition,
  host: Host,
): readonly string[] {
  if (definition.skills !== undefined) return withNoneSkill(definition.skills);
  const root = host.skillsDir ?? definition.skillsRoot;
  return withNoneSkill(discoverInstalledSkills(root));
}

type RefusedFile = {
  readonly name: string;
  readonly problem: "unparseable" | "unknown-format" | "oversized";
  readonly field?: string;
};

export type FolderReading =
  | {
      readonly skill: string;
      readonly folder: string;
      readonly status: "missing";
    }
  | {
      readonly skill: string;
      readonly folder: string;
      readonly status: "read";
      readonly records: number;
      readonly temps: number;
      readonly refused: readonly RefusedFile[];
    };

type ReadRecord = { readonly name: string; readonly record: UseRecord };

type SuiteReading = {
  readonly folders: readonly FolderReading[];
  readonly records: readonly ReadRecord[];
};

export const stateRepair =
  "Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute path, or set HOME, then run skills-retro again.";

export function readSuite(
  stateRoot: string,
  skills: readonly string[],
  host: Host,
): SuiteReading {
  const folders: FolderReading[] = [];
  const records: ReadRecord[] = [];
  for (const skill of skills) {
    const folder = recordsFolder(stateRoot, skill);
    const listing = recordLog({
      root: folder,
      format: formatUseRecord,
      parse: parseUseRecord,
      maxBytes: recordMaxBytes,
      files: host.files,
    }).list();
    if (listing.kind === "missing") {
      folders.push({ skill, folder, status: "missing" });
      continue;
    }
    records.push(
      ...listing.records.map((read) => ({
        name: `${skill}/${read.name}`,
        record: read.record,
      })),
    );
    folders.push({
      skill,
      folder,
      status: "read",
      records: listing.records.length,
      temps: listing.temps,
      refused: listing.refused.map((refused) => ({ ...refused })),
    });
  }
  return { folders, records };
}

export function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}
