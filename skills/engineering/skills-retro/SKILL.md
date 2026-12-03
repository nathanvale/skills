---
name: skills-retro
description: "Look back over the use records that test-design, typescript-design and node-design wrote: what went wrong, what repeats in one skill and across skills, and which rules the skills lack."
disable-model-invocation: true
---

# Skills retro

Each of test-design, typescript-design and node-design ends every mode with its Report step, which writes one use record through its own bundled CLI. This skill reads all of them through its own bundled CLI; it never edits a record.

## Run

Resolve `<skill-dir>` as the folder containing this `SKILL.md`, then run:

```sh
bun <skill-dir>/dist/cli.mjs pattern list --json
```

`--threshold <n>` sets how many distinct known sessions make a pattern (2 when omitted).

1. **Patterns first:** for each, give its signature (`<skill>:<rule id>:<gap kind>`), its sessions and repositories, and the notes of the records behind it.
2. **Cross-skill patterns** next: one gap kind on one rule family (`decide`, `check` or `row`) in two or more skills points at the shared pattern words, not one skill.
3. **Candidates** last: one session so far; name them and move on.
4. **Refused records and missing folders:** name every refused record with its problem (unparseable, oversized or unknown-format) and every missing records folder. A missing folder means that skill has written no record here yet.
5. **Agree actions** with the person, one pattern at a time.

Repeats in one session count once, and records with an unknown session never count toward a pattern.

Done when your reply covers every pattern, cross-skill pattern, candidate, refused record and missing folder in the data, or says there were none.
