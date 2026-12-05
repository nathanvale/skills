import type {
  CommitIndex,
  DeduplicatedFinding,
  Origin,
  OrphanFinding,
  OrphanReview,
  ReadRecord,
  SelfReportedFilesOpened,
  UnknownOriginRecord,
  UsageBaselineEntry,
} from "./patterns-join.ts";
import {
  buildCommitIndex,
  compareText,
  dedupeFindings,
  filesOpenedOf,
  gapRule,
  originForBuild,
  originKey,
  orphanReviewsOf,
  repositoryOf,
  sessionOf,
  unknownRecordsOf,
  usageBaselineOf,
} from "./patterns-join.ts";
import type { FindingSource, GapKind } from "./use-record-types.ts";

type RecordSummary = {
  readonly name: string;
  readonly kind: "build" | "finding";
  readonly source?: FindingSource;
  readonly matchedSources?: readonly FindingSource[];
  readonly matchedRecords?: readonly string[];
  readonly time: string;
  readonly session: string | null;
  readonly origin: Origin | null;
  readonly introducedBy?: string;
  readonly file?: string;
  readonly line?: number | "unknown";
  readonly repository: string | null;
  readonly note: string;
  readonly selfReportedFilesOpened?: readonly string[];
};

type SignatureGroup = {
  readonly signature: string;
  readonly skill: string;
  readonly rule: string;
  readonly gap: GapKind;
  readonly origins: number;
  readonly repositories: number;
  readonly records: readonly RecordSummary[];
};

type CrossSkillPattern = {
  readonly key: string;
  readonly family: string;
  readonly gap: GapKind;
  readonly skills: readonly string[];
  readonly origins: number;
  readonly signatures: readonly string[];
};

export type PatternReport = {
  readonly threshold: number;
  readonly patterns: readonly SignatureGroup[];
  readonly candidates: readonly SignatureGroup[];
  readonly unattributed: readonly SignatureGroup[];
  readonly crossSkill: readonly CrossSkillPattern[];
  readonly noneFindings: readonly OrphanFinding[];
  readonly usageBaseline: readonly UsageBaselineEntry[];
  readonly orphans: {
    readonly reviews: readonly OrphanReview[];
    readonly reviewFindings: readonly OrphanFinding[];
    readonly fixFindings: readonly OrphanFinding[];
  };
  readonly filesOpened: readonly SelfReportedFilesOpened[];
  readonly unknownRecords: readonly UnknownOriginRecord[];
};

type GapUse = {
  readonly signature: string;
  readonly skill: string;
  readonly rule: string;
  readonly gap: GapKind;
  readonly origin: Origin | null;
  readonly repository: string | null;
  readonly summary: RecordSummary;
};

function distinct(values: readonly (string | null)[]): number {
  return new Set(values.filter((value) => value !== null)).size;
}

function distinctOrigins(uses: readonly GapUse[]): number {
  return distinct(
    uses.map((one) => (one.origin === null ? null : originKey(one.origin))),
  );
}

function buildGapUses(records: readonly ReadRecord[]): readonly GapUse[] {
  return records.flatMap((read): GapUse[] => {
    if (read.record.kind !== "build" || read.record.outcome.kind !== "gap")
      return [];
    const rule = gapRule(read.record.outcome.gap).value;
    const gap = read.record.outcome.gap.kind;
    const skill = read.record.skill.value;
    const origin = originForBuild(read.record);
    const repository = repositoryOf(read.record);
    return [
      {
        signature: `${skill}:${rule}:${gap}`,
        skill,
        rule,
        gap,
        origin,
        repository,
        summary: {
          name: read.name,
          kind: "build",
          time: read.record.time.value,
          session: sessionOf(read.record),
          origin,
          repository,
          note: read.record.note.value,
          selfReportedFilesOpened: [...read.record.filesOpened],
        },
      },
    ];
  });
}

function findingGapUse(
  finding: DeduplicatedFinding,
  index: CommitIndex,
): GapUse | null {
  const { record, name } = finding.primary;
  if (record.skill.value === "none" || record.rule === "none") return null;
  const skill = record.skill.value;
  const rule = record.rule.value;
  const gap = record.gap;
  const repository = repositoryOf(record);
  const joinedFiles =
    finding.origin?.kind === "session"
      ? index.filesBySessionAndSkill.get(`${finding.origin.id}\0${skill}`)
      : undefined;
  const summary: RecordSummary = {
    name,
    kind: "finding",
    source: record.source,
    matchedSources: finding.matchedSources,
    matchedRecords: finding.matchedRecords,
    time: record.time.value,
    session: sessionOf(record),
    origin: finding.origin,
    introducedBy:
      record.introducedBy === "unknown" ? "unknown" : record.introducedBy.value,
    file: record.file === "unknown" ? "unknown" : record.file.value,
    line: record.line === "unknown" ? "unknown" : record.line.value,
    repository,
    note: record.why.value,
    ...(joinedFiles === undefined
      ? {}
      : { selfReportedFilesOpened: [...joinedFiles] }),
  };
  return {
    signature: `${skill}:${rule}:${gap}`,
    skill,
    rule,
    gap,
    origin: finding.origin,
    repository,
    summary,
  };
}

function grouped<T>(
  items: readonly T[],
  key: (item: T) => string,
): ReadonlyMap<string, readonly T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return groups;
}

function signatureGroup(uses: readonly GapUse[]): SignatureGroup | null {
  const [first] = uses;
  if (first === undefined) return null;
  return {
    signature: first.signature,
    skill: first.skill,
    rule: first.rule,
    gap: first.gap,
    origins: distinctOrigins(uses),
    repositories: distinct(uses.map((one) => one.repository)),
    records: uses
      .map((one) => one.summary)
      .toSorted((left, right) => compareText(left.name, right.name)),
  };
}

function ranked(left: SignatureGroup, right: SignatureGroup): number {
  return (
    right.origins - left.origins ||
    right.repositories - left.repositories ||
    compareText(left.signature, right.signature)
  );
}

function crossSkillPatterns(
  uses: readonly GapUse[],
): readonly CrossSkillPattern[] {
  const attributed = uses.filter((one) => one.origin !== null);
  return [
    ...grouped(
      attributed,
      (one) => `${one.rule.split(".")[0] ?? ""}:${one.gap}`,
    ),
  ]
    .flatMap(([key, members]): CrossSkillPattern[] => {
      const [first] = members;
      const skills = [...new Set(members.map((one) => one.skill))].toSorted(
        compareText,
      );
      if (first === undefined || skills.length < 2) return [];
      return [
        {
          key,
          family: key.split(":")[0] ?? "",
          gap: first.gap,
          skills,
          origins: distinctOrigins(members),
          signatures: [
            ...new Set(members.map((one) => one.signature)),
          ].toSorted(compareText),
        },
      ];
    })
    .toSorted(
      (left, right) =>
        right.skills.length - left.skills.length ||
        right.origins - left.origins ||
        compareText(left.key, right.key),
    );
}

export function findPatterns(
  records: readonly ReadRecord[],
  threshold: number,
): PatternReport {
  const index = buildCommitIndex(records);
  const deduped = dedupeFindings(records, index);
  const findingUses = deduped.active.flatMap((finding) => {
    const gapUse = findingGapUse(finding, index);
    return gapUse === null ? [] : [gapUse];
  });
  const uses = [...buildGapUses(records), ...findingUses];
  const groups = [...grouped(uses, (one) => one.signature).values()]
    .flatMap((members) => {
      const group = signatureGroup(members);
      return group === null ? [] : [group];
    })
    .toSorted(ranked);
  return {
    threshold,
    patterns: groups.filter((group) => group.origins >= threshold),
    candidates: groups.filter(
      (group) => group.origins > 0 && group.origins < threshold,
    ),
    unattributed: groups.filter((group) => group.origins === 0),
    crossSkill: crossSkillPatterns(uses),
    noneFindings: deduped.noneFindings,
    usageBaseline: usageBaselineOf(records, deduped.active),
    orphans: {
      reviews: orphanReviewsOf(records, index),
      reviewFindings: deduped.orphanReviewFindings,
      fixFindings: deduped.orphanFixFindings,
    },
    filesOpened: filesOpenedOf(records),
    unknownRecords: unknownRecordsOf(records),
  };
}
