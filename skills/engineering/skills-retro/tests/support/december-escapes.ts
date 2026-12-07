import { plant } from "./records.ts";

export const shas = {
  build1: "1".repeat(40),
  fix1a: "2".repeat(40),
  fix1b: "3".repeat(40),
  clean1: "4".repeat(40),
  clean2: "5".repeat(40),
  clean3: "6".repeat(40),
  preE3: "7".repeat(40),
  preE4a: "8".repeat(40),
  preE4b: "9".repeat(40),
  preE4c: "a".repeat(40),
  preE4d: "b".repeat(40),
  fixDone1: "c".repeat(40),
  fixDone2: "d".repeat(40),
  fixDone3: "e".repeat(40),
} as const;

type CleanBuildInput = {
  readonly skill: string;
  readonly session: string;
  readonly commits: readonly string[];
  readonly rulesUsed: readonly string[];
  readonly filesOpened?: readonly string[];
  readonly time: string;
};

export function cleanBuildRecord(input: CleanBuildInput): string {
  return `${JSON.stringify({
    format: 2,
    kind: "build",
    time: input.time,
    session: { kind: "known", id: input.session },
    repository: { kind: "known", id: "example/ledger" },
    skill: input.skill,
    mode: "steer",
    taskKind: "feature",
    rulesUsed: input.rulesUsed,
    filesOpened: input.filesOpened ?? ["SKILL.md", "report.md"],
    outcome: { kind: "clean" },
    pushback: "none",
    commits: input.commits,
    note: "Clean run.",
  })}\n`;
}

type ReviewInput = {
  readonly skill: string;
  readonly session: string;
  readonly reviewed: string;
  readonly cleanRules: readonly string[];
  readonly time: string;
};

export function reviewRecord(input: ReviewInput): string {
  return `${JSON.stringify({
    format: 2,
    kind: "review",
    time: input.time,
    session: { kind: "known", id: input.session },
    repository: { kind: "known", id: "example/ledger" },
    skill: input.skill,
    note: "",
    reviewed: input.reviewed,
    cleanRules: input.cleanRules,
  })}\n`;
}

type FindingBaseInput = {
  readonly skill: string;
  readonly session: string;
  readonly priority?: "P0" | "P1";
  readonly rule: string;
  readonly gap: "missing-rule" | "wrong-rule" | "unclear" | "not-reached";
  readonly why: string;
  readonly file: string;
  readonly line: number | "unknown";
  readonly introducedBy: string;
  readonly time: string;
};

type ReviewFindingInput = Omit<FindingBaseInput, "line"> & {
  readonly line: number;
};

type FixFindingInput = FindingBaseInput & {
  readonly fixedIn: string;
  readonly finding: string;
  readonly expected: string;
  readonly actual: string;
};

function findingBase(source: "review" | "fix", input: FindingBaseInput) {
  return {
    format: 2,
    kind: "finding",
    source,
    time: input.time,
    session: { kind: "known", id: input.session },
    repository: { kind: "known", id: "example/ledger" },
    skill: input.skill,
    note: "",
    priority: input.priority ?? "P1",
    rule: input.rule,
    gap: input.gap,
    why: input.why,
    file: input.file,
    line: input.line,
    introducedBy: input.introducedBy,
  };
}

export function reviewFindingRecord(input: ReviewFindingInput): string {
  return `${JSON.stringify(findingBase("review", input))}\n`;
}

export function fixFindingRecord(input: FixFindingInput): string {
  return `${JSON.stringify({
    ...findingBase("fix", input),
    fixedIn: input.fixedIn,
    finding: input.finding,
    expected: input.expected,
    actual: input.actual,
  })}\n`;
}

export function plantDecemberEscapes(
  state: string,
  options: { readonly omitE2a?: boolean } = {},
): void {
  const testDesignFiles: Record<string, string> = {
    "01-build-1.json": cleanBuildRecord({
      skill: "test-design",
      session: "run-build-1",
      commits: [shas.build1],
      rulesUsed: ["decide.cases-from-spec"],
      filesOpened: ["SKILL.md", "report.md"],
      time: "2026-12-05T01:00:00.000Z",
    }),
    "02-build-fix-1.json": cleanBuildRecord({
      skill: "test-design",
      session: "run-fix-1",
      commits: [shas.fix1a, shas.fix1b],
      rulesUsed: ["decide.cases-from-spec"],
      filesOpened: ["SKILL.md", "report.md"],
      time: "2026-12-05T02:00:00.000Z",
    }),
    "03-clean-2.json": cleanBuildRecord({
      skill: "test-design",
      session: "run-clean-2",
      commits: [shas.clean2],
      rulesUsed: ["decide.cases-from-spec"],
      filesOpened: ["SKILL.md", "report.md"],
      time: "2026-12-05T03:00:00.000Z",
    }),
    "04-review-1.json": reviewRecord({
      skill: "test-design",
      session: "rev-1",
      reviewed: shas.build1,
      cleanRules: ["check.tautological", "check.hidden-layer"],
      time: "2026-12-05T01:30:00.000Z",
    }),
    "05-e1-review.json": reviewFindingRecord({
      skill: "test-design",
      session: "rev-1",
      rule: "check.silent-zero",
      gap: "not-reached",
      why: "Custom scanner silently dropped section prose.",
      file: "src/audit.ts",
      line: 42,
      introducedBy: shas.build1,
      time: "2026-12-05T01:31:00.000Z",
    }),
    "06-e1-fix.json": fixFindingRecord({
      skill: "test-design",
      session: "run-fix-1",
      rule: "check.silent-zero",
      gap: "not-reached",
      why: "Custom scanner silently dropped section prose.",
      file: "src/audit.ts",
      line: 42,
      introducedBy: shas.build1,
      fixedIn: shas.fix1a,
      finding: "https://example.test/example/ledger/pull/206#e1",
      expected: "Audit matches reader on section prose.",
      actual: "Audit returned empty findings.",
      time: "2026-12-05T02:05:00.000Z",
    }),
    "08-e2b-fix.json": fixFindingRecord({
      skill: "test-design",
      session: "run-clean-2",
      rule: "decide.cases-from-spec",
      gap: "not-reached",
      why: "Interleaved marked and unmarked chapters missed.",
      file: "src/blocks.ts",
      line: 88,
      introducedBy: shas.build1,
      fixedIn: shas.clean2,
      finding: "https://example.test/example/ledger/pull/206#e2b",
      expected: "Unchanged chapter order preserved.",
      actual: "Unmarked chapters moved to the end.",
      time: "2026-12-05T03:05:00.000Z",
    }),
    "09-e4a-fix.json": fixFindingRecord({
      skill: "test-design",
      session: "rev-retro",
      rule: "row.crash-consistency",
      gap: "unclear",
      why: "Atomic write skipped fsync on temp file and folder.",
      file: "src/store.ts",
      line: 19,
      introducedBy: shas.preE4a,
      fixedIn: shas.fixDone1,
      finding: "https://example.test/example/ledger/pull/210#e4a",
      expected: "Write fsyncs temp file and parent folder.",
      actual: "Write renamed without fsync.",
      time: "2026-12-05T04:00:00.000Z",
    }),
  };

  if (options.omitE2a !== true) {
    testDesignFiles["07-e2a-fix.json"] = fixFindingRecord({
      skill: "test-design",
      session: "run-clean-2",
      rule: "decide.cases-from-spec",
      gap: "not-reached",
      why: "Kept and new chapter line coordinates mixed in sort.",
      file: "src/order.ts",
      line: 61,
      introducedBy: shas.fix1b,
      fixedIn: shas.clean2,
      finding: "https://example.test/example/ledger/pull/206#e2a",
      expected: "Spliced chapters keep stable order.",
      actual: "Sort undid the splice.",
      time: "2026-12-05T03:04:00.000Z",
    });
  }

  plant(state, "test-design", testDesignFiles);

  plant(state, "typescript-design", {
    "01-build-1.json": cleanBuildRecord({
      skill: "typescript-design",
      session: "run-build-1",
      commits: [shas.build1],
      rulesUsed: ["decide.parse"],
      filesOpened: ["SKILL.md", "report.md"],
      time: "2026-12-05T01:01:00.000Z",
    }),
    "02-clean-1.json": cleanBuildRecord({
      skill: "typescript-design",
      session: "run-clean-1",
      commits: [shas.clean1],
      rulesUsed: ["decide.brand"],
      filesOpened: ["SKILL.md", "report.md"],
      time: "2026-12-05T01:10:00.000Z",
    }),
    "03-e3-fix.json": fixFindingRecord({
      skill: "typescript-design",
      session: "run-clean-1",
      rule: "decide.brand",
      gap: "unclear",
      why: "Unverified label printed as count name.",
      file: "src/format.ts",
      line: 33,
      introducedBy: shas.preE3,
      fixedIn: shas.clean1,
      finding: "https://example.test/example/ledger/pull/205#e3",
      expected: "Writer output parses back cleanly.",
      actual: "Reader refused generated chapter line.",
      time: "2026-12-05T01:12:00.000Z",
    }),
    "04-e4c-fix.json": fixFindingRecord({
      skill: "typescript-design",
      session: "rev-retro",
      rule: "decide.tag",
      gap: "not-reached",
      why: "Window jump carried as null instead of tagged state.",
      file: "src/plan.ts",
      line: 74,
      introducedBy: shas.preE4c,
      fixedIn: shas.fixDone2,
      finding: "https://example.test/example/ledger/pull/210#e4c",
      expected: "Skipped days represented as a tagged state.",
      actual: "Skipped days dropped with null.",
      time: "2026-12-05T04:02:00.000Z",
    }),
  });

  plant(state, "node-design", {
    "01-clean-3.json": cleanBuildRecord({
      skill: "node-design",
      session: "run-clean-3",
      commits: [shas.clean3],
      rulesUsed: ["decide.own-state"],
      filesOpened: ["SKILL.md", "report.md"],
      time: "2026-12-05T03:30:00.000Z",
    }),
  });

  plant(state, "none", {
    "01-e4b-fix.json": fixFindingRecord({
      skill: "none",
      session: "rev-retro",
      rule: "none",
      gap: "missing-rule",
      why: "Writers followed symbolic links outside root.",
      file: "src/writer.ts",
      line: 15,
      introducedBy: shas.preE4b,
      fixedIn: shas.fixDone3,
      finding: "https://example.test/example/ledger/pull/210#e4b",
      expected: "Real path resolved before root check.",
      actual: "Symlink plus dot-dot bypassed guard.",
      time: "2026-12-05T04:01:00.000Z",
    }),
    "02-e4d-fix.json": fixFindingRecord({
      skill: "none",
      session: "rev-retro",
      rule: "none",
      gap: "missing-rule",
      why: "Guard refusal text from spec was never built.",
      file: "src/guard.ts",
      line: 10,
      introducedBy: shas.preE4d,
      fixedIn: shas.fixDone3,
      finding: "https://example.test/example/ledger/pull/210#e4d",
      expected: "Spec refusal message present.",
      actual: "Spec item omitted.",
      time: "2026-12-05T04:03:00.000Z",
    }),
  });
}
