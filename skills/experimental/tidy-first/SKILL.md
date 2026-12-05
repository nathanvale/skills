---
name: tidy-first
description: "Keep structure changes apart from behaviour changes and decide when to tidy. Use when a builder, fixer or reviewer card names it, before a change that needs code moved first, in a review-fix round, when a size or Fallow gate forces an extraction, or when reviewing for mixed or mislabelled commits."
---

# Tidy First

Owns timing, scope and commit shape for TypeScript. Module shape: `codebase-design`. Tests: `test-design`. PR body: `pr`. Sources: [sources.md](sources.md).

## Core rule

A commit changes **structure** (layout, names, extraction, moves, deleting unreachable code) or **behaviour** (anything a caller, user or test can observe). One kind per commit. Structure lands first.

Why: a structure commit is checked only for "nothing changed". Our worst recent bugs hid as behaviour inside `refactor:` and `test:` commits that review passed.

- The label is a promise. `refactor:` and `style:` change no behaviour. `test(...)` touches only test paths. `perf:` is behaviour, backed by a measurement.
- A changed literal on a reachable path is behaviour: `3` to `4` is not a rename.
- A `refactor:` body names the change it prepares, or the gate that forced it.
- Exempt: generated or tool diffs (lockfiles, pin moves, template upgrades), planted-fault patches, carried code, docs or config-only changes.
- Moving rule text in docs or skills splits the same way: move first, reword after.

## Decide: first, after, later, never

Before the first edit, put each mess you notice in one bucket.

| Bucket | Test |
|---|---|
| First | Tidy plus change costs less than the change alone, and you are sure of the move. |
| After | Seen only once the change worked, or forced by a gate (Fallow duplication, file size). Lands before review. |
| Later | Off this change's path. One line in the PR's "Parked" section; link an issue if it should outlive the PR. |
| Never | The file never changes (`git log --follow`), the code is a spike, or it is only taste. |

- A tidy needing a public, persisted or cross-package decision is design work: treat it as behaviour.
- **Emergency** means an incident or data at risk, never a deadline. Sprout the new logic into a new tested function, or wrap the old one; the commit body says why the tidy waited, and an issue holds it.

## Stop boundary

State it in one line before the first edit: "Tidying only what the change to X needs: A, B. Stop after those."

- Name the smell, the tidying ([catalogue.md](catalogue.md)) and the files. All else goes to Later.
- One tidying type per commit. A tidy that exposes the next: note it, stop.
- Needs more than the boundary allows: leave the code whole and park it. A half-tidy hides the smell.
- At a size or Fallow limit, move a cohesive part to a new module. Keep code and assertions whole; a deleted assertion is behaviour.
- Stopped mid-move: save the diff (`git diff`) in your prefixed temp folder or on a parked branch, return to last green, note the planned move.

## Before you move code

- No test fails on a planted bug in the code you will move: get it under test first with [under-test.md](under-test.md).
- Merging or inverting a condition, reusing an existing helper, sliding across `await`, extracting untested code, changing a signature or an exported interface: run the matching check in [safety-checks.md](safety-checks.md).
- Type check and run affected tests after each move. Unexplained red: back to last green, smaller step.

## Tidy commit contract

1. Assertions, expected values, fixtures and snapshots are unchanged; test call sites may follow a rename.
2. Public types and exports are identical, or every caller moves in the same commit. Published exports change by add, migrate, remove.
3. Type check, lint and Fallow report nothing new.
4. It adds no cast, `any`, `!`, `@ts-expect-error`, suppression or recorded hit. `as const`, `satisfies` and `import ... as` are fine.
5. No temporary name survives.
6. A reader sees no behaviour change, and one revert leaves no outside effect.

A bug found while tidying gets its own `fix:` commit with a test, after the tidy.

## Git and PRs

- History stays as pushed: add commits, stage named paths or hunks.
- Mixed before the first push: redo on a fresh branch from the base, tidy commits then behaviour, using the saved diff.
- Mixed after a push: add commits, or open a fresh PR in tidy-then-behaviour order.
- Squash-merge repositories keep the split only on the branch. A tidy forced by a gate, or spanning more than one module, goes in its own PR merged first.
- Workers commit; the coordinator pushes and posts.

## Review-fix rounds

- One commit per finding. A finding that needs a move first gets a `refactor:` commit, then the fix.
- A reviewer's structure suggestion (rename, move, dedupe, one-click AI fix) lands as its own `refactor:` commit or goes to Parked. Reply naming where it went.
- Tidying a fake or helper is its own commit, assertions unchanged.

## Review

The reviewer is never the author. Through `code-review`, walk [review-checklist.md](review-checklist.md) line by line. Report P1 when a structure or test commit changes behaviour, otherwise a parked P2. End PASS or FIX.

Review is done when every checklist line is named as a finding or as clean.

Gates: [gates.md](gates.md). Builder card paragraph: [builder.md](builder.md).
