---
name: skills-retro
description: "Look back over the use records that test-design, typescript-design and node-design wrote: what went wrong, what repeats in one skill and across skills, and which rules the skills lack."
disable-model-invocation: true
---

# Skills retro

Each installed skill that ships a `rule-ledger.json` writes use records (build, review and finding) through its own bundled CLI, and escapes owned by no design skill live under `none/records`. This skill reads all of them through its own bundled CLI; it never edits a record.

## Run

Resolve `<skill-dir>` as the folder containing this `SKILL.md`, then run:

```sh
bun <skill-dir>/dist/cli.mjs pattern list --json
```

`--threshold <n>` sets how many distinct origins (build session, else introducing commit) make a pattern (2 when omitted).

1. **Patterns first:** for each, give its signature (`<skill>:<rule id>:<gap kind>`), its origins and repositories, and the notes of the records behind it.
2. **Cross-skill patterns** next: one gap kind on one rule family (`decide`, `check` or `row`) in two or more skills points at the shared pattern words, not one skill.
3. **Candidates:** fewer distinct origins than the threshold; name them and move on.
4. **Unattributed groups** last: all records for the signature have no known origin (neither session nor introducing commit); show their notes, and never count them toward the threshold.
5. **Orphans, `none` findings, usage baseline and self-reported files opened:** review unmatched reviews and escapes (`orphans`), `none` findings (counted with no signature), the per-rule usage baseline (`usageBaseline`), and builders' self-reported `filesOpened`.
6. **Refused records and missing folders:** name every refused record with its problem (unparseable, oversized or unknown-format) and every missing records folder. A missing folder means that skill has written no record here yet.
7. **Agree actions** with the person, one pattern at a time.
8. **Draft an eval case** for each pattern the person wants held, into the eval pack folder they name:

   ```sh
   bun <skill-dir>/dist/cli.mjs draft-eval <signature> --pack <absolute pack folder> --json
   ```

   It writes `<skill>--<rule id>--<gap kind>/brief.md` and `answer-key.json`, and refuses to overwrite a case that exists. Write the brief's task before the case runs; the case must go red on the current skill and green after the fix.

Repeats from one origin count once, and records with neither a known session nor a known introducing commit never count toward a pattern.

Done when your reply covers every pattern, cross-skill pattern, candidate, unattributed group, refused record and missing folder in the data, or says there were none, and names each case `draft-eval` wrote or refused.
