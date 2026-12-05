import type {
  BuildRecord,
  FindingRecord,
  Gap,
  GapKind,
  RuleId,
  UseRecord,
} from "./use-record.ts";
import type { FindingSource } from "./use-record-types.ts";

export type ReadRecord = { readonly name: string; readonly record: UseRecord };

export type Origin =
  | { readonly kind: "session"; readonly id: string }
  | { readonly kind: "commit"; readonly sha: string };

export type UsageBaselineEntry = {
  readonly skill: string;
  readonly rule: string;
  readonly used: number;
  readonly clean: number;
  readonly missed: number;
};

export type OrphanReview = {
  readonly name: string;
  readonly skill: string;
  readonly time: string;
  readonly session: string | null;
  readonly reviewed: string;
};

export type OrphanFinding = {
  readonly name: string;
  readonly skill: string;
  readonly source: FindingSource;
  readonly rule: string;
  readonly gap: GapKind;
  readonly file: string;
  readonly introducedBy: string;
  readonly origin: Origin | null;
  readonly why: string;
};

export type SelfReportedFilesOpened = {
  readonly record: string;
  readonly skill: string;
  readonly session: string | null;
  readonly source: "self-reported";
  readonly files: readonly string[];
};

export type UnknownOriginRecord = {
  readonly name: string;
  readonly kind: "build" | "review" | "finding";
  readonly skill: string;
  readonly time: string;
};

export type DeduplicatedFinding = {
  readonly primary: { readonly name: string; readonly record: FindingRecord };
  readonly matchedSources: readonly FindingSource[];
  readonly matchedRecords: readonly string[];
  readonly origin: Origin | null;
};

export type CommitIndex = {
  readonly sessionByCommit: ReadonlyMap<string, string>;
  readonly buildCommits: ReadonlySet<string>;
  readonly filesBySessionAndSkill: ReadonlyMap<string, readonly string[]>;
};

type FindingDedupeResult = {
  readonly active: readonly DeduplicatedFinding[];
  readonly noneFindings: readonly OrphanFinding[];
  readonly orphanReviewFindings: readonly OrphanFinding[];
  readonly orphanFixFindings: readonly OrphanFinding[];
};

type ReadFinding = { readonly name: string; readonly record: FindingRecord };

export function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function gapRule(gap: Gap): RuleId {
  return gap.kind === "missing-rule" ? gap.nearest : gap.rule;
}

export function sessionOf(record: UseRecord): string | null {
  return record.session.kind === "known" ? record.session.id.value : null;
}

export function repositoryOf(record: UseRecord): string | null {
  return record.repository.kind === "known" ? record.repository.id.value : null;
}

export function originKey(origin: Origin): string {
  return origin.kind === "session"
    ? `session:${origin.id}`
    : `commit:${origin.sha}`;
}

function indexBuildRecord(
  record: BuildRecord,
  sessionByCommit: Map<string, string>,
  buildCommits: Set<string>,
  filesBySessionAndSkill: Map<string, readonly string[]>,
): void {
  const session = sessionOf(record);
  if (session !== null) {
    const filesKey = `${session}\0${record.skill.value}`;
    if (!filesBySessionAndSkill.has(filesKey))
      filesBySessionAndSkill.set(filesKey, [...record.filesOpened]);
  }
  if (record.commits === "unknown") return;
  for (const commit of record.commits) {
    buildCommits.add(commit.value);
    if (session !== null && !sessionByCommit.has(commit.value))
      sessionByCommit.set(commit.value, session);
  }
}

export function buildCommitIndex(records: readonly ReadRecord[]): CommitIndex {
  const sessionByCommit = new Map<string, string>();
  const buildCommits = new Set<string>();
  const filesBySessionAndSkill = new Map<string, readonly string[]>();
  const sorted = [...records].toSorted((left, right) =>
    compareText(left.name, right.name),
  );
  for (const read of sorted) {
    if (read.record.kind === "build")
      indexBuildRecord(
        read.record,
        sessionByCommit,
        buildCommits,
        filesBySessionAndSkill,
      );
  }
  return { sessionByCommit, buildCommits, filesBySessionAndSkill };
}

export function originForBuild(record: BuildRecord): Origin | null {
  const session = sessionOf(record);
  if (session !== null) return { kind: "session", id: session };
  if (record.commits !== "unknown" && record.commits.length > 0) {
    const first = record.commits[0];
    if (first !== undefined) return { kind: "commit", sha: first.value };
  }
  return null;
}

function originForFinding(
  record: FindingRecord,
  index: CommitIndex,
): Origin | null {
  if (record.introducedBy === "unknown") return null;
  const session = index.sessionByCommit.get(record.introducedBy.value);
  if (session !== undefined) return { kind: "session", id: session };
  return { kind: "commit", sha: record.introducedBy.value };
}

function findingRuleValue(record: FindingRecord): string {
  return record.rule === "none" ? "none" : record.rule.value;
}

function findingFileValue(record: FindingRecord): string {
  return record.file === "unknown" ? "unknown" : record.file.value;
}

function findingIntroducedByValue(record: FindingRecord): string {
  return record.introducedBy === "unknown"
    ? "unknown"
    : record.introducedBy.value;
}

function toOrphanFinding(read: ReadFinding, index: CommitIndex): OrphanFinding {
  return {
    name: read.name,
    skill: read.record.skill.value,
    source: read.record.source,
    rule: findingRuleValue(read.record),
    gap: read.record.gap,
    file: findingFileValue(read.record),
    introducedBy: findingIntroducedByValue(read.record),
    origin: originForFinding(read.record, index),
    why: read.record.why.value,
  };
}

function dedupeKeyOf(record: FindingRecord): string | null {
  if (record.introducedBy === "unknown" || record.file === "unknown")
    return null;
  const rule = findingRuleValue(record);
  if (record.skill.value === "none" || rule === "none") return null;
  return `${record.skill.value}\0${record.introducedBy.value}\0${record.file.value}\0${rule}`;
}

function isNoneFinding(record: FindingRecord): boolean {
  return record.skill.value === "none" || record.rule === "none";
}

function sortOrphanFindings(
  items: readonly OrphanFinding[],
): readonly OrphanFinding[] {
  return [...items].toSorted((left, right) =>
    compareText(left.name, right.name),
  );
}

type DedupeCollector = {
  readonly active: DeduplicatedFinding[];
  readonly noneFindings: OrphanFinding[];
  readonly orphanReviewFindings: OrphanFinding[];
  readonly orphanFixFindings: OrphanFinding[];
};

function collectUnmatchedFinding(
  item: ReadFinding,
  index: CommitIndex,
  collector: DedupeCollector,
): void {
  const orphan = toOrphanFinding(item, index);
  if (item.record.source === "review")
    collector.orphanReviewFindings.push(orphan);
  else collector.orphanFixFindings.push(orphan);
  collector.active.push({
    primary: item,
    matchedSources: [item.record.source],
    matchedRecords: [item.name],
    origin: originForFinding(item.record, index),
  });
}

function collectKeyedGroup(
  group: readonly ReadFinding[],
  index: CommitIndex,
  collector: DedupeCollector,
): void {
  const sources = new Set(group.map((item) => item.record.source));
  if (sources.has("review") && sources.has("fix")) {
    const primary =
      group.find((item) => item.record.source === "fix") ?? group[0];
    if (primary === undefined) return;
    collector.active.push({
      primary,
      matchedSources: ["review", "fix"],
      matchedRecords: group.map((item) => item.name).toSorted(compareText),
      origin: originForFinding(primary.record, index),
    });
    return;
  }
  for (const item of group) collectUnmatchedFinding(item, index, collector);
}

export function dedupeFindings(
  records: readonly ReadRecord[],
  index: CommitIndex,
): FindingDedupeResult {
  const collector: DedupeCollector = {
    active: [],
    noneFindings: [],
    orphanReviewFindings: [],
    orphanFixFindings: [],
  };
  const keyed = new Map<string, ReadFinding[]>();
  const sortedFindings = records
    .flatMap((read): ReadFinding[] =>
      read.record.kind === "finding"
        ? [{ name: read.name, record: read.record }]
        : [],
    )
    .toSorted((left, right) => compareText(left.name, right.name));

  for (const item of sortedFindings) {
    if (isNoneFinding(item.record)) {
      const orphan = toOrphanFinding(item, index);
      collector.noneFindings.push(orphan);
      collector.orphanFixFindings.push(orphan);
      continue;
    }
    const key = dedupeKeyOf(item.record);
    if (key === null) {
      collectUnmatchedFinding(item, index, collector);
      continue;
    }
    const group = keyed.get(key) ?? [];
    group.push(item);
    keyed.set(key, group);
  }

  for (const group of keyed.values())
    collectKeyedGroup(group, index, collector);

  return {
    active: collector.active,
    noneFindings: sortOrphanFindings(collector.noneFindings),
    orphanReviewFindings: sortOrphanFindings(collector.orphanReviewFindings),
    orphanFixFindings: sortOrphanFindings(collector.orphanFixFindings),
  };
}

export function orphanReviewsOf(
  records: readonly ReadRecord[],
  index: CommitIndex,
): readonly OrphanReview[] {
  return records
    .flatMap((read): OrphanReview[] => {
      if (read.record.kind !== "review") return [];
      const reviewed =
        read.record.reviewed === "unknown"
          ? "unknown"
          : read.record.reviewed.value;
      if (reviewed !== "unknown" && index.buildCommits.has(reviewed)) return [];
      return [
        {
          name: read.name,
          skill: read.record.skill.value,
          time: read.record.time.value,
          session: sessionOf(read.record),
          reviewed,
        },
      ];
    })
    .toSorted((left, right) => compareText(left.name, right.name));
}

type MutableBaseline = {
  readonly skill: string;
  readonly rule: string;
  used: number;
  clean: number;
  missed: number;
};

function baselineSlot(
  map: Map<string, MutableBaseline>,
  skill: string,
  rule: string,
): MutableBaseline {
  const key = `${skill}\0${rule}`;
  const existing = map.get(key);
  if (existing !== undefined) return existing;
  const created: MutableBaseline = {
    skill,
    rule,
    used: 0,
    clean: 0,
    missed: 0,
  };
  map.set(key, created);
  return created;
}

function countBuildBaseline(
  map: Map<string, MutableBaseline>,
  record: BuildRecord,
): void {
  const skill = record.skill.value;
  for (const rule of new Set(record.rulesUsed.map((r) => r.value))) {
    const slot = baselineSlot(map, skill, rule);
    slot.used += 1;
    if (record.outcome.kind === "clean") slot.clean += 1;
  }
  if (record.outcome.kind === "gap") {
    const missedRule = gapRule(record.outcome.gap).value;
    baselineSlot(map, skill, missedRule).missed += 1;
  }
}

function countReviewBaseline(
  map: Map<string, MutableBaseline>,
  skill: string,
  cleanRules: readonly RuleId[],
): void {
  for (const rule of new Set(cleanRules.map((r) => r.value)))
    baselineSlot(map, skill, rule).clean += 1;
}

export function usageBaselineOf(
  records: readonly ReadRecord[],
  findings: readonly DeduplicatedFinding[],
): readonly UsageBaselineEntry[] {
  const map = new Map<string, MutableBaseline>();
  for (const read of records) {
    if (read.record.kind === "build") countBuildBaseline(map, read.record);
    else if (read.record.kind === "review")
      countReviewBaseline(map, read.record.skill.value, read.record.cleanRules);
  }
  for (const finding of findings) {
    const rule = findingRuleValue(finding.primary.record);
    if (finding.primary.record.skill.value !== "none" && rule !== "none")
      baselineSlot(map, finding.primary.record.skill.value, rule).missed += 1;
  }
  return [...map.values()]
    .map((entry) => ({
      skill: entry.skill,
      rule: entry.rule,
      used: entry.used,
      clean: entry.clean,
      missed: entry.missed,
    }))
    .toSorted(
      (left, right) =>
        compareText(left.skill, right.skill) ||
        compareText(left.rule, right.rule),
    );
}

export function filesOpenedOf(
  records: readonly ReadRecord[],
): readonly SelfReportedFilesOpened[] {
  return records
    .flatMap((read): SelfReportedFilesOpened[] => {
      if (read.record.kind !== "build") return [];
      return [
        {
          record: read.name,
          skill: read.record.skill.value,
          session: sessionOf(read.record),
          source: "self-reported",
          files: [...read.record.filesOpened],
        },
      ];
    })
    .toSorted((left, right) => compareText(left.record, right.record));
}

function hasNoOrigin(record: UseRecord): boolean {
  switch (record.kind) {
    case "build":
      return (
        record.session.kind === "unknown" &&
        (record.commits === "unknown" || record.commits.length === 0)
      );
    case "review":
      return record.session.kind === "unknown" && record.reviewed === "unknown";
    case "finding":
      return record.introducedBy === "unknown";
    default: {
      const unhandled: never = record;
      return unhandled;
    }
  }
}

export function unknownRecordsOf(
  records: readonly ReadRecord[],
): readonly UnknownOriginRecord[] {
  return records
    .flatMap((read): UnknownOriginRecord[] => {
      if (!hasNoOrigin(read.record)) return [];
      return [
        {
          name: read.name,
          kind: read.record.kind,
          skill: read.record.skill.value,
          time: read.record.time.value,
        },
      ];
    })
    .toSorted((left, right) => compareText(left.name, right.name));
}
