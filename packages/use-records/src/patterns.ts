import type { Gap, GapKind, RuleId, UseRecord } from "./use-record.ts";

type ReadRecord = { readonly name: string; readonly record: UseRecord };

type RecordSummary = {
  readonly name: string;
  readonly time: string;
  readonly session: string | null;
  readonly repository: string | null;
  readonly note: string;
};

type SignatureGroup = {
  readonly signature: string;
  readonly skill: string;
  readonly rule: string;
  readonly gap: GapKind;
  readonly sessions: number;
  readonly repositories: number;
  readonly records: readonly RecordSummary[];
};

type CrossSkillPattern = {
  readonly key: string;
  readonly family: string;
  readonly gap: GapKind;
  readonly skills: readonly string[];
  readonly sessions: number;
  readonly signatures: readonly string[];
};

export type PatternReport = {
  readonly threshold: number;
  readonly patterns: readonly SignatureGroup[];
  readonly candidates: readonly SignatureGroup[];
  readonly unattributed: readonly SignatureGroup[];
  readonly crossSkill: readonly CrossSkillPattern[];
};

type GapUse = {
  readonly read: ReadRecord;
  readonly gap: Gap;
  readonly signature: string;
};

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function gapRule(gap: Gap): RuleId {
  return gap.kind === "missing-rule" ? gap.nearest : gap.rule;
}

function sessionOf(record: UseRecord): string | null {
  return record.session.kind === "known" ? record.session.id.value : null;
}

function repositoryOf(record: UseRecord): string | null {
  return record.repository.kind === "known" ? record.repository.id.value : null;
}

function distinct(values: readonly (string | null)[]): number {
  return new Set(values.filter((value) => value !== null)).size;
}

function gapUses(records: readonly ReadRecord[]): readonly GapUse[] {
  return records.flatMap((read) => {
    if (read.record.kind !== "build") return [];
    const { outcome, skill } = read.record;
    if (outcome.kind !== "gap") return [];
    const signature = `${skill.value}:${gapRule(outcome.gap).value}:${outcome.gap.kind}`;
    return [{ read, gap: outcome.gap, signature }];
  });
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

function summaryOf(read: ReadRecord): RecordSummary {
  return {
    name: read.name,
    time: read.record.time.value,
    session: sessionOf(read.record),
    repository: repositoryOf(read.record),
    note: read.record.note.value,
  };
}

function signatureGroup(uses: readonly GapUse[]): SignatureGroup | null {
  const [first] = uses;
  if (first === undefined) return null;
  const records = uses.map((one) => one.read.record);
  return {
    signature: first.signature,
    skill: first.read.record.skill.value,
    rule: gapRule(first.gap).value,
    gap: first.gap.kind,
    sessions: distinct(records.map(sessionOf)),
    repositories: distinct(records.map(repositoryOf)),
    records: uses
      .map((one) => summaryOf(one.read))
      .toSorted((left, right) => compareText(left.name, right.name)),
  };
}

function ranked(left: SignatureGroup, right: SignatureGroup): number {
  return (
    right.sessions - left.sessions ||
    right.repositories - left.repositories ||
    compareText(left.signature, right.signature)
  );
}

function crossSkillPatterns(
  uses: readonly GapUse[],
): readonly CrossSkillPattern[] {
  const attributed = uses.filter((one) => sessionOf(one.read.record) !== null);
  return [
    ...grouped(
      attributed,
      (one) => `${gapRule(one.gap).value.split(".")[0] ?? ""}:${one.gap.kind}`,
    ),
  ]
    .flatMap(([key, members]): CrossSkillPattern[] => {
      const [first] = members;
      const skills = [
        ...new Set(members.map((one) => one.read.record.skill.value)),
      ].toSorted(compareText);
      if (first === undefined || skills.length < 2) return [];
      return [
        {
          key,
          family: key.split(":")[0] ?? "",
          gap: first.gap.kind,
          skills,
          sessions: distinct(members.map((one) => sessionOf(one.read.record))),
          signatures: [
            ...new Set(members.map((one) => one.signature)),
          ].toSorted(compareText),
        },
      ];
    })
    .toSorted(
      (left, right) =>
        right.skills.length - left.skills.length ||
        right.sessions - left.sessions ||
        compareText(left.key, right.key),
    );
}

export function findPatterns(
  records: readonly ReadRecord[],
  threshold: number,
): PatternReport {
  const uses = gapUses(records);
  const groups = [...grouped(uses, (one) => one.signature).values()]
    .flatMap((members) => {
      const group = signatureGroup(members);
      return group === null ? [] : [group];
    })
    .toSorted(ranked);
  return {
    threshold,
    patterns: groups.filter((group) => group.sessions >= threshold),
    candidates: groups.filter(
      (group) => group.sessions > 0 && group.sessions < threshold,
    ),
    unattributed: groups.filter((group) => group.sessions === 0),
    crossSkill: crossSkillPatterns(uses),
  };
}
