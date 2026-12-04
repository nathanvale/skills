import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  anyText,
  baseEnv,
  entriesIn,
  envelopeOf,
  folderMode,
  killedWriter,
  matching,
  recordsIn,
  runCli,
  writersAtBarrier,
} from "@repo/use-records/testing";

setDefaultTimeout(60_000);

const cli = join(import.meta.dir, "..", "dist", "cli.mjs");

type Fields = Readonly<Record<string, readonly string[]>>;

const gapUse: Fields = {
  "--mode": ["steer"],
  "--task-kind": ["durable-state"],
  "--rule": ["row.crash-consistency", "decide.independent-reader"],
  "--file": ["situations.md", "SKILL.md"],
  "--outcome": ["gap"],
  "--gap": ["not-reached"],
  "--gap-rule": ["row.crash-consistency"],
  "--pushback": ["none"],
  "--note": ["Skipped the crash row until the review asked for it."],
};

function argsOf(fields: Fields): readonly string[] {
  return [
    "report",
    "add",
    ...Object.entries(fields).flatMap(([option, values]) =>
      values.flatMap((value) => [option, value]),
    ),
    "--json",
  ];
}

function without(fields: Fields, ...options: readonly string[]): Fields {
  return Object.fromEntries(
    Object.entries(fields).filter(([option]) => !options.includes(option)),
  );
}

function withField(
  fields: Fields,
  option: string,
  values: readonly string[],
): Fields {
  return { ...fields, [option]: values };
}

function withRepository(folder: string): void {
  mkdirSync(join(folder, ".git"));
  writeFileSync(
    join(folder, ".git", "config"),
    '[core]\n\tbare = false\n[remote "origin"]\n\turl = git@github.com:example/widgets.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n',
  );
}

function inState<T>(run: (state: string, records: string) => T): T {
  const state = testFolder("report-state-");
  try {
    return run(state, join(state, "test-design", "records"));
  } finally {
    rmSync(state, { recursive: true, force: true });
  }
}

describe("report add stores one validated version 1 record", () => {
  test("a gap use is stored whole, with the time, session and repository the CLI stamps", () => {
    inState((state, records) => {
      const project = join(state, "project");
      mkdirSync(join(project, "src"), { recursive: true });
      withRepository(project);
      const before = new Date().toISOString();
      const ran = runCli(cli, argsOf(gapUse), {
        cwd: join(project, "src"),
        env: { ...baseEnv(state), CLAUDE_CODE_SESSION_ID: "session-one" },
      });
      const after = new Date().toISOString();
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: 0,
        envelope: { result: { causeCode: "SUCCESS_UNCHANGED" } },
      });
      const [stored, ...others] = recordsIn(records);
      expect(others).toEqual([]);
      const time: unknown = Reflect.get(Object(stored?.body), "time");
      if (typeof time !== "string") throw new Error("The record has no time.");
      expect(time >= before && time <= after).toBe(true);
      const storedFile: unknown = stored;
      expect(storedFile).toEqual({
        name: matching(
          new RegExp(
            `^${time.replaceAll(/[:.]/g, "-")}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.json$`,
          ),
        ),
        mode: 0o600,
        body: {
          format: 1,
          time,
          session: { kind: "known", id: "session-one" },
          skill: "test-design",
          mode: "steer",
          taskKind: "durable-state",
          rulesUsed: ["decide.independent-reader", "row.crash-consistency"],
          filesOpened: ["SKILL.md", "situations.md"],
          outcome: {
            kind: "gap",
            gap: { kind: "not-reached", rule: "row.crash-consistency" },
          },
          pushback: "none",
          repository: { kind: "known", id: "example/widgets" },
          note: "Skipped the crash row until the review asked for it.",
        },
      });
      expect(folderMode(records)).toBe(0o700);
      expect(entriesIn(records)).toEqual([stored?.name ?? "no record"]);
    });
  });

  test("a clean use with no session variable and no git folder stores unknown session and repository", () => {
    inState((state, records) => {
      const ran = runCli(
        cli,
        argsOf({
          "--mode": ["teach"],
          "--task-kind": ["other"],
          "--outcome": ["clean"],
          "--pushback": ["none"],
        }),
        { cwd: state, env: baseEnv(state) },
      );
      expect(ran.exitCode).toBe(0);
      expect(recordsIn(records).map((file) => file.body)).toEqual([
        {
          format: 1,
          time: anyText(),
          session: { kind: "unknown" },
          skill: "test-design",
          mode: "teach",
          taskKind: "other",
          rulesUsed: [],
          filesOpened: [],
          outcome: { kind: "clean" },
          pushback: "none",
          repository: { kind: "unknown" },
          note: "",
        },
      ]);
    });
  });

  test("a missing-rule gap names its nearest rule", () => {
    inState((state, records) => {
      const ran = runCli(
        cli,
        argsOf(
          withField(
            withField(gapUse, "--gap", ["missing-rule"]),
            "--gap-rule",
            ["row.races"],
          ),
        ),
        { cwd: state, env: baseEnv(state) },
      );
      expect(ran.exitCode).toBe(0);
      expect(recordsIn(records).map((file) => file.body)).toMatchObject([
        {
          outcome: {
            kind: "gap",
            gap: { kind: "missing-rule", nearest: "row.races" },
          },
        },
      ]);
    });
  });

  const notes: readonly (readonly [string, string])[] = [
    ["500 ASCII bytes", "a".repeat(500)],
    ["250 two-byte characters, 500 bytes", "é".repeat(250)],
  ];

  test.each(notes)("a note of %s is accepted", (_name, text) => {
    inState((state, records) => {
      const ran = runCli(cli, argsOf(withField(gapUse, "--note", [text])), {
        cwd: state,
        env: baseEnv(state),
      });
      expect(ran.exitCode).toBe(0);
      expect(recordsIn(records).map((file) => file.body)).toMatchObject([
        { note: text },
      ]);
    });
  });
});

type Refusal = {
  readonly exitCode: number;
  readonly causeCode: string;
  readonly message: unknown;
  readonly repair: unknown;
};

const usage = (message: string): Refusal => ({
  exitCode: 2,
  causeCode: "USAGE_INVALID_INVOCATION",
  message,
  repair: "Correct the invocation using this command's discovery.",
});

const domain = (causeCode: string, message: RegExp): Refusal => ({
  exitCode: 3,
  causeCode,
  message: matching(message),
  repair: matching(/^Repair: /),
});

const refusals: readonly (readonly [string, Fields, Refusal])[] = [
  [
    "--mode outside steer, review and teach",
    withField(gapUse, "--mode", ["audit"]),
    usage("The option --mode must be one of: steer, review, teach."),
  ],
  [
    "--mode missing",
    without(gapUse, "--mode"),
    usage("The required option --mode is missing."),
  ],
  [
    "--task-kind of another skill",
    withField(gapUse, "--task-kind", ["streams-and-buffers"]),
    usage(
      "The option --task-kind must be one of: cli-process, concurrency, durable-state, fixtures-and-doubles, harness, time, unit-logic, other.",
    ),
  ],
  [
    "--task-kind missing",
    without(gapUse, "--task-kind"),
    usage("The required option --task-kind is missing."),
  ],
  [
    "--rule of another skill",
    withField(gapUse, "--rule", ["decide.tag"]),
    usage(
      "The option --rule must be one of: decide.inject-clock, decide.wait-on-event, decide.failure-names-cause, decide.own-data, decide.seam-volatile-only, decide.guard-condition-alone, decide.positive-control, decide.honest-oracle, decide.independent-reader, decide.cases-from-spec, decide.assert-every-output, decide.calls-leaving-process, decide.delete-when-redundant, check.tautological, check.implementation-coupled, check.unproven-sensitivity, check.two-claims, check.timing-by-luck, check.hidden-layer, check.silent-zero, check.test-only-accessor, check.leaking-override, check.faking-code-under-test, check.masked-guard, check.unproved, row.table-cases, row.crash-consistency, row.races, row.time, row.direct-clock-read, row.command-process, row.in-process-seam, row.outside-dependency, row.stored-layout, row.new-refusal-or-bound, row.suite-strength, row.flaky-test, row.redundant-test, row.slow-suite, row.direct-volatile-read, row.module-level-provider, row.wide-fake, row.fake-contract, row.structural-rule, row.invariant-comment, row.stateful-module, row.several-guards, row.ignored-input, row.wrote-nothing, row.write-fails-after-bytes, row.executable-model, row.past-bug, row.server-port, row.decide-and-do, row.effects-as-values, row.two-call-operation, row.hard-private-method, row.files-database-locks, row.worth-keeping, row.several-inputs-outputs, row.joined-conditions, row.uncovered-line, row.flag-or-output-change, row.query-and-command, row.covered-not-checked, row.parts-unit-tested, row.many-doubles, row.untested-code-change, row.where-to-test, row.passing-other-branch, row.new-behaviour-legacy, row.module-cannot-load, row.cannot-build, row.swap-dependency, row.refactor-before-tests.",
    ),
  ],
  [
    "--file outside the skill",
    withField(gapUse, "--file", ["README.md"]),
    usage(
      "The option --file must be one of: SKILL.md, owned-copies.md, report.md, review-checklist.md, situations.md, sources.md, vocabulary.md.",
    ),
  ],
  [
    "--outcome outside clean and gap",
    withField(gapUse, "--outcome", ["partial"]),
    usage("The option --outcome must be one of: clean, gap."),
  ],
  [
    "--outcome missing",
    without(gapUse, "--outcome"),
    usage("The required option --outcome is missing."),
  ],
  [
    "--gap outside its four kinds",
    withField(gapUse, "--gap", ["vague"]),
    usage(
      "The option --gap must be one of: missing-rule, wrong-rule, unclear, not-reached.",
    ),
  ],
  [
    "--gap-rule not defined",
    withField(gapUse, "--gap-rule", ["row.never-defined"]),
    usage(
      "The option --gap-rule must be one of: decide.inject-clock, decide.wait-on-event, decide.failure-names-cause, decide.own-data, decide.seam-volatile-only, decide.guard-condition-alone, decide.positive-control, decide.honest-oracle, decide.independent-reader, decide.cases-from-spec, decide.assert-every-output, decide.calls-leaving-process, decide.delete-when-redundant, check.tautological, check.implementation-coupled, check.unproven-sensitivity, check.two-claims, check.timing-by-luck, check.hidden-layer, check.silent-zero, check.test-only-accessor, check.leaking-override, check.faking-code-under-test, check.masked-guard, check.unproved, row.table-cases, row.crash-consistency, row.races, row.time, row.direct-clock-read, row.command-process, row.in-process-seam, row.outside-dependency, row.stored-layout, row.new-refusal-or-bound, row.suite-strength, row.flaky-test, row.redundant-test, row.slow-suite, row.direct-volatile-read, row.module-level-provider, row.wide-fake, row.fake-contract, row.structural-rule, row.invariant-comment, row.stateful-module, row.several-guards, row.ignored-input, row.wrote-nothing, row.write-fails-after-bytes, row.executable-model, row.past-bug, row.server-port, row.decide-and-do, row.effects-as-values, row.two-call-operation, row.hard-private-method, row.files-database-locks, row.worth-keeping, row.several-inputs-outputs, row.joined-conditions, row.uncovered-line, row.flag-or-output-change, row.query-and-command, row.covered-not-checked, row.parts-unit-tested, row.many-doubles, row.untested-code-change, row.where-to-test, row.passing-other-branch, row.new-behaviour-legacy, row.module-cannot-load, row.cannot-build, row.swap-dependency, row.refactor-before-tests.",
    ),
  ],
  [
    "--pushback outside none and disagreed",
    withField(gapUse, "--pushback", ["maybe"]),
    usage("The option --pushback must be one of: none, disagreed."),
  ],
  [
    "--pushback missing",
    without(gapUse, "--pushback"),
    usage("The required option --pushback is missing."),
  ],
  [
    "--outcome gap without --gap",
    without(gapUse, "--gap"),
    domain(
      "DOMAIN_REPORT_GAP_MISSING",
      /^--outcome gap needs --gap; nothing was recorded\. Repair: /,
    ),
  ],
  [
    "--outcome gap without --gap-rule",
    without(gapUse, "--gap-rule"),
    domain(
      "DOMAIN_REPORT_GAP_MISSING",
      /^--outcome gap needs --gap-rule; nothing was recorded\. Repair: /,
    ),
  ],
  [
    "--outcome clean with --gap",
    withField(without(gapUse, "--gap-rule"), "--outcome", ["clean"]),
    domain(
      "DOMAIN_REPORT_GAP_UNEXPECTED",
      /^--outcome clean takes neither --gap nor --gap-rule; nothing was recorded\. Repair: /,
    ),
  ],
  [
    "--outcome clean with --gap-rule",
    withField(without(gapUse, "--gap"), "--outcome", ["clean"]),
    domain(
      "DOMAIN_REPORT_GAP_UNEXPECTED",
      /^--outcome clean takes neither --gap nor --gap-rule; nothing was recorded\. Repair: /,
    ),
  ],
  [
    "--note of 501 ASCII bytes",
    withField(gapUse, "--note", ["a".repeat(501)]),
    domain(
      "DOMAIN_REPORT_NOTE_TOO_LONG",
      /^--note: The note is 501 UTF-8 bytes; the bound is 500\. Nothing was recorded\. Repair: /,
    ),
  ],
  [
    "--note of 251 characters and 501 bytes",
    withField(gapUse, "--note", [`${"é".repeat(250)}a`]),
    domain(
      "DOMAIN_REPORT_NOTE_TOO_LONG",
      /^--note: The note is 501 UTF-8 bytes; the bound is 500\. Nothing was recorded\. Repair: /,
    ),
  ],
];

describe("report add refuses each field condition broken alone, and writes nothing", () => {
  test.each(refusals)("%s", (_name, fields, refusal) => {
    inState((state, records) => {
      const ran = runCli(cli, argsOf(fields), {
        cwd: state,
        env: baseEnv(state),
      });
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: refusal.exitCode,
        envelope: {
          message: refusal.message,
          result: {
            causeCode: refusal.causeCode,
            repairAction: refusal.repair,
          },
        },
      });
      expect(entriesIn(records)).toEqual([]);
    });
  });

  test("a relative NATHANVALE_SKILLS_STATE_HOME is refused by name, and nothing is written", () => {
    inState((state) => {
      const ran = runCli(cli, argsOf(gapUse), {
        cwd: state,
        env: {
          ...baseEnv(state),
          NATHANVALE_SKILLS_STATE_HOME: "relative/state",
        },
      });
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: 3,
        envelope: {
          message: matching(
            /^NATHANVALE_SKILLS_STATE_HOME: NATHANVALE_SKILLS_STATE_HOME is relative\/state, which is not an absolute path\. Nothing was recorded\. Repair: /,
          ),
          result: {
            causeCode: "DOMAIN_REPORT_STATE_ROOT_INVALID",
            repairAction: matching(/^Repair: /),
          },
        },
      });
      expect(entriesIn(join(state, "relative"))).toEqual([]);
      expect(entriesIn(state)).toEqual([]);
    });
  });

  test("a records folder that cannot be made is refused, and no record is added", () => {
    inState((state, records) => {
      writeFileSync(join(state, "test-design"), "not a folder\n");
      const ran = runCli(cli, argsOf(gapUse), {
        cwd: state,
        env: baseEnv(state),
      });
      expect({
        exitCode: ran.exitCode,
        envelope: envelopeOf(ran),
      }).toMatchObject({
        exitCode: 3,
        envelope: {
          message: matching(
            /^Could not write a record in .+\/test-design\/records \(ENOTDIR\); no record was added\. Repair: /,
          ),
          result: {
            causeCode: "DOMAIN_REPORT_WRITE_FAILED",
            repairAction: matching(/^Repair: /),
          },
        },
      });
      expect(entriesIn(state)).toEqual(["test-design"]);
      expect(entriesIn(records)).toEqual([]);
    });
  });
});

describe("report add under concurrency and a crash", () => {
  test.each([2, 8])(
    "%i writers held at a start barrier all land, one file each",
    async (count) => {
      const state = testFolder("report-state-");
      try {
        const ran = await writersAtBarrier(
          count,
          cli,
          (index) =>
            argsOf(withField(gapUse, "--note", [`Writer ${String(index)}.`])),
          { cwd: state, env: baseEnv(state) },
        );
        expect(
          ran.map((one) => ({ exitCode: one.exitCode, stderr: one.stderr })),
        ).toEqual(
          Array.from({ length: count }, () => ({ exitCode: 0, stderr: "" })),
        );
        const stored = recordsIn(join(state, "test-design", "records"));
        expect(
          stored
            .map((file): unknown => Reflect.get(Object(file.body), "note"))
            .toSorted(),
        ).toEqual(
          Array.from(
            { length: count },
            (_, index) => `Writer ${String(index)}.`,
          ).toSorted(),
        );
        expect(new Set(stored.map((file) => file.name)).size).toBe(count);
      } finally {
        rmSync(state, { recursive: true, force: true });
      }
    },
  );

  test("a writer killed between its temp write and its rename leaves no record and blocks no later write", () => {
    inState((state, records) => {
      const killed = Bun.spawnSync(
        [...killedWriter(records, "2026-12-03T09-33-00-000Z-killed")],
        { cwd: state, stdout: "pipe", stderr: "pipe", timeout: 20_000 },
      );
      expect({
        signal: killed.signalCode,
        stderr: killed.stderr.toString(),
      }).toEqual({
        signal: "SIGKILL",
        stderr: "",
      });
      expect(entriesIn(records)).toEqual([
        ".2026-12-03T09-33-00-000Z-killed.json.tmp",
      ]);
      expect(recordsIn(records)).toEqual([]);
      const later = runCli(cli, argsOf(gapUse), {
        cwd: state,
        env: baseEnv(state),
      });
      expect(later.exitCode).toBe(0);
      expect(recordsIn(records)).toHaveLength(1);
    });
  });
});
