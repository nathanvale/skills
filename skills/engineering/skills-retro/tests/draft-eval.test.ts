import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { baseEnv, envelopeOf, runCli } from "@repo/use-records/testing";
import { inState, plant, record, recordV2 } from "./support/records.ts";

setDefaultTimeout(60_000);

const cli = join(import.meta.dir, "..", "dist", "cli.mjs");
const signature = "test-design:row.races:not-reached";
const caseFolder = "test-design--row.races--not-reached";

function draft(state: string, ...args: readonly string[]) {
  const ran = runCli(cli, ["draft-eval", ...args, "--json"], {
    cwd: state,
    env: baseEnv(state),
  });
  return { exitCode: ran.exitCode, envelope: envelopeOf(ran) };
}

function withPattern(state: string): string {
  plant(state, "test-design", {
    "a.json": record({}),
    "b.json": record({ session: "s2" }),
  });
  const pack = join(state, "pack");
  mkdirSync(pack);
  return pack;
}

const brief = `# Eval case draft: ${signature}

Drafted by skills-retro from the use records below. Write the task before you run it.

- Skill: test-design
- Rule: row.races
- Gap kind: not-reached
- Sessions: 2
- Repositories: 1

## What the records say

- 2026-12-03T09:33:00.000Z, session s1, example/widgets: Fixture.
- 2026-12-03T09:33:00.000Z, session s2, example/widgets: Fixture.

## Task for the agent under test

Write a task that needs rule row.races of test-design, in the situation the records describe, without naming the rule.

## Red and green

The case must go red on the current skill and green after the fix to row.races.
`;

describe("skills-retro draft-eval writes a draft eval case into a pack", () => {
  test("a pattern's signature gets a brief and an answer key in its own case folder", () => {
    inState((state) => {
      const pack = withPattern(state);
      expect(draft(state, signature, "--pack", pack)).toMatchObject({
        exitCode: 0,
        envelope: {
          message: `Drafted ${join(pack, caseFolder)} from 2 records; write its task before you run it.`,
          result: {
            effectClass: "repository-local",
            causeCode: "SUCCESS_COMPLETED",
            transactionState: "completed",
            effects: {
              completed: ["eval-case.draft"],
              remaining: [],
              uncertain: [],
              inventoryComplete: true,
            },
            data: {
              folder: join(pack, caseFolder),
              files: ["answer-key.json", "brief.md"],
            },
          },
        },
      });
      expect(readdirSync(join(pack, caseFolder)).toSorted()).toEqual([
        "answer-key.json",
        "brief.md",
      ]);
      expect(readFileSync(join(pack, caseFolder, "brief.md"), "utf8")).toBe(
        brief,
      );
      const key: unknown = JSON.parse(
        readFileSync(join(pack, caseFolder, "answer-key.json"), "utf8"),
      );
      expect(key).toEqual({
        format: 1,
        signature,
        skill: "test-design",
        expected: { rule: "row.races", gap: "not-reached" },
        records: ["test-design/a.json", "test-design/b.json"],
      });
    });
  });

  test("draft-eval drafts a case from format 2 build records", () => {
    inState((state) => {
      plant(state, "test-design", {
        "a.json": recordV2({ session: "s1", commits: ["a".repeat(40)] }),
        "b.json": recordV2({ session: "s2", commits: ["b".repeat(40)] }),
      });
      const pack = join(state, "pack");
      mkdirSync(pack);
      expect(draft(state, signature, "--pack", pack)).toMatchObject({
        exitCode: 0,
        envelope: {
          message: `Drafted ${join(pack, caseFolder)} from 2 records; write its task before you run it.`,
          result: {
            causeCode: "SUCCESS_COMPLETED",
            data: {
              folder: join(pack, caseFolder),
              files: ["answer-key.json", "brief.md"],
            },
          },
        },
      });
      expect(readFileSync(join(pack, caseFolder, "brief.md"), "utf8")).toBe(
        brief,
      );
    });
  });

  test("draft-eval refuses when only a format 3 file carries the signature, and writes nothing", () => {
    inState((state) => {
      const formatThree = recordV2({ session: "s1" }).replace(
        '"format":2',
        '"format":3',
      );
      plant(state, "test-design", { "v3.json": formatThree });
      const pack = join(state, "pack");
      mkdirSync(pack);
      expect(draft(state, signature, "--pack", pack)).toMatchObject({
        exitCode: 3,
        envelope: {
          result: { causeCode: "DOMAIN_RETRO_SIGNATURE_UNKNOWN" },
        },
      });
      expect(readdirSync(pack)).toEqual([]);
    });
  });

  test("draft-eval names the offending field when only a malformed format 2 record carries the signature", () => {
    inState((state) => {
      const badCommits = JSON.stringify({
        ...JSON.parse(recordV2({ session: "s1" })),
        commits: ["ABC"],
      });
      plant(state, "test-design", { "bad-commits.json": badCommits });
      const pack = join(state, "pack");
      mkdirSync(pack);
      const ran = draft(state, signature, "--pack", pack);
      expect(ran).toMatchObject({
        exitCode: 3,
        envelope: {
          result: { causeCode: "DOMAIN_RETRO_SIGNATURE_UNKNOWN" },
        },
      });
      const message = String(Reflect.get(Object(ran.envelope), "message"));
      expect(message).toContain("bad-commits.json");
      expect(message).toContain("commits");
      expect(readdirSync(pack)).toEqual([]);
    });
  });

  test("a second draft of the same case is refused and leaves the first byte for byte", () => {
    inState((state) => {
      const pack = withPattern(state);
      expect(draft(state, signature, "--pack", pack).exitCode).toBe(0);
      writeFileSync(join(pack, caseFolder, "brief.md"), "Edited by hand.\n");
      expect(draft(state, signature, "--pack", pack)).toMatchObject({
        exitCode: 3,
        envelope: {
          message: `${join(pack, caseFolder)} already exists; nothing was written. Repair: Edit the existing case, or move it out of the pack, then run draft-eval again.`,
          result: {
            causeCode: "DOMAIN_RETRO_CASE_EXISTS",
            effects: {
              completed: [],
              remaining: [],
              uncertain: [],
              inventoryComplete: true,
            },
          },
        },
      });
      expect(readFileSync(join(pack, caseFolder, "brief.md"), "utf8")).toBe(
        "Edited by hand.\n",
      );
    });
  });

  test("an empty case folder already in the pack is refused too", () => {
    inState((state) => {
      const pack = withPattern(state);
      mkdirSync(join(pack, caseFolder));
      expect(draft(state, signature, "--pack", pack)).toMatchObject({
        exitCode: 3,
        envelope: { result: { causeCode: "DOMAIN_RETRO_CASE_EXISTS" } },
      });
      expect(readdirSync(join(pack, caseFolder))).toEqual([]);
    });
  });

  test("a signature no record carries is refused, and the pack stays empty", () => {
    inState((state) => {
      const pack = withPattern(state);
      expect(
        draft(state, "test-design:row.time:unclear", "--pack", pack),
      ).toMatchObject({
        exitCode: 3,
        envelope: {
          message:
            "No use record carries test-design:row.time:unclear; nothing was written. Repair: Pick a signature that skills-retro pattern list reports, then run draft-eval again.",
          result: { causeCode: "DOMAIN_RETRO_SIGNATURE_UNKNOWN" },
        },
      });
      expect(readdirSync(pack)).toEqual([]);
    });
  });

  test("a pack folder that does not exist is refused", () => {
    inState((state) => {
      withPattern(state);
      const missing = join(state, "no-pack");
      expect(draft(state, signature, "--pack", missing)).toMatchObject({
        exitCode: 3,
        envelope: {
          message: `${missing} is not a folder; nothing was written. Repair: Create the eval pack folder, or pass the path of an existing one with --pack, then run draft-eval again.`,
          result: { causeCode: "DOMAIN_RETRO_PACK_MISSING" },
        },
      });
      expect(readdirSync(state).toSorted()).toEqual(["pack", "test-design"]);
    });
  });

  test.each([
    [
      "a malformed signature",
      (pack: string) => ["test-design:races", "--pack", pack],
    ],
    ["a relative pack", () => [signature, "--pack", "pack"]],
  ])("%s is refused by the kernel", (_name, args) => {
    inState((state) => {
      const pack = withPattern(state);
      expect(draft(state, ...args(pack))).toMatchObject({
        exitCode: 2,
        envelope: { result: { causeCode: "USAGE_INVALID_INVOCATION" } },
      });
      expect(readdirSync(join(state, "pack"))).toEqual([]);
    });
  });

  test("a failed draft write does not block a retry after the named repair", () => {
    inState((state) => {
      const pack = withPattern(state);
      chmodSync(pack, 0o500);
      try {
        expect(draft(state, signature, "--pack", pack)).toMatchObject({
          exitCode: 3,
          envelope: {
            result: {
              causeCode: "DOMAIN_RETRO_WRITE_FAILED",
            },
          },
        });
      } finally {
        chmodSync(pack, 0o700);
      }
      rmSync(join(pack, caseFolder), { recursive: true, force: true });
      expect(draft(state, signature, "--pack", pack)).toMatchObject({
        exitCode: 0,
        envelope: {
          result: {
            causeCode: "SUCCESS_COMPLETED",
            transactionState: "completed",
          },
        },
      });
      const pending = runCli(cli, ["pending", "--json"], {
        cwd: state,
        env: baseEnv(state),
      });
      expect({
        exitCode: pending.exitCode,
        envelope: envelopeOf(pending),
      }).toMatchObject({
        exitCode: 0,
        envelope: {
          result: {
            causeCode: "SUCCESS_UNCHANGED",
            data: { unfinished: [] },
          },
        },
      });
    });
  });
});
