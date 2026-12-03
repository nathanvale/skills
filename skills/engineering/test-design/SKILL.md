---
name: test-design
description: "Design or change tests, fixtures, test doubles or harnesses, or review existing tests. Use before editing any repository test artifact, or when asked to review test design."
---

# Test Design

- **Situations:** scan [situations.md](situations.md) before a review, before writing new code or tests, and when a decision below does not settle the case: it maps what you see in the code to what to reach for.
- **Citing a book, chapter, item or section** (any mode): first follow [owned-copies.md](owned-copies.md).

## Steer (default)

You were asked to design, write or change tests.

1. **Brief.** Before your first edit, write these five lines, and repeat them in your final reply:
   - **Behaviour:** the promise a consumer can see.
   - **Seam:** the public seam the test crosses, and why that layer is the lowest one that honestly reaches the claim. Agree a new or disputed seam with the user before you write the test.
   - **Oracle:** where the expected result comes from, sharing no code with the thing under test.
   - **Red:** one seeded fault per guard the tests pin: the smallest change that must make them fail (for a bound, `>` to `>=`).
   - **Unproved:** what the tests leave out: platforms, skipped cases, hosted systems.
2. **Write** the tests, applying every decision under Decide.
3. **Update** every reader of what you changed, other tests included: search for the old names; list any you cannot see.
4. **Prove red.** Seed one fault at a time, see every new test go red at least once, and restore each. Propose a planted fault (a seeded fault the repository keeps as a record) for each new refusal or bound.
5. **Check** the tests against every line of [review-checklist.md](review-checklist.md).

<!-- BEGIN:skills-blocks-steer-mode-done -->

Steer is done when your final reply gives the result of every line of Done and names the gate you added or proposed.

<!-- END:skills-blocks-steer-mode-done -->

<!-- BEGIN:skills-blocks-report-step@steer -->

**Report.** Run `bun <skill-dir>/dist/cli.mjs report add` with this use's facts, where `<skill-dir>` is the folder holding this `SKILL.md`:

- `--mode`: steer, review or teach, the mode you are ending.
- `--task-kind`: one of the kinds `report add --help` lists.
- `--rule` for each rule you applied and `--file` for each skill file you opened, repeated; a rule id is the code span that opens each Decide line, review checklist line and situations row.
- `--outcome clean`, or `--outcome gap` with `--gap` and `--gap-rule`: `missing-rule` (no rule covered the case; give the nearest rule), `wrong-rule` (a rule led you wrong), `unclear` (you could not apply a rule as written) or `not-reached` (a rule applied but you reached it too late or not at all).
- `--pushback disagreed` when the person or a reviewer disagreed with this skill's advice; otherwise `--pushback none`.
- `--note`: at most one plain sentence; no code, secrets or paths.

Done when it confirms or refuses. On a refusal, fix the named field once if the repair line says how; otherwise state the refusal in one line and finish. Records are written only by this command.

<!-- END:skills-blocks-report-step@steer -->

## Review

You were asked to review tests.

<!-- BEGIN:skills-blocks-review-mode -->

Change nothing. Open [review-checklist.md](review-checklist.md) and walk every line of it, one at a time.

Trace each finding through the code before you report it. A defect visible in the code itself, such as a timer not cleared in `finally`, is traced; label as a guess only a claim that needs runtime behaviour you could not check.

Report each finding with its file, line, traced or guess, the checklist line it hits, the smallest fix and any gate that would hold it. Then give one verdict: **sound**, **fix-first** or **rethink**.

Review is done when your reply names every line of review-checklist.md as a finding or as clean.

<!-- END:skills-blocks-review-mode -->

<!-- BEGIN:skills-blocks-report-step@review -->

**Report.** Run `bun <skill-dir>/dist/cli.mjs report add` with this use's facts, where `<skill-dir>` is the folder holding this `SKILL.md`:

- `--mode`: steer, review or teach, the mode you are ending.
- `--task-kind`: one of the kinds `report add --help` lists.
- `--rule` for each rule you applied and `--file` for each skill file you opened, repeated; a rule id is the code span that opens each Decide line, review checklist line and situations row.
- `--outcome clean`, or `--outcome gap` with `--gap` and `--gap-rule`: `missing-rule` (no rule covered the case; give the nearest rule), `wrong-rule` (a rule led you wrong), `unclear` (you could not apply a rule as written) or `not-reached` (a rule applied but you reached it too late or not at all).
- `--pushback disagreed` when the person or a reviewer disagreed with this skill's advice; otherwise `--pushback none`.
- `--note`: at most one plain sentence; no code, secrets or paths.

Done when it confirms or refuses. On a refusal, fix the named field once if the repair line says how; otherwise state the refusal in one line and finish. Records are written only by this command.

<!-- END:skills-blocks-report-step@review -->

## Teach

A person asks for help understanding, for example "how should we test this?" or "what does that mean?".

1. **Ground** it: state each case at the code's public seam, as the caller sees it: the input there and what comes back.
2. **Name** the decision and its situations row.
3. **Show** its lesson: open the row's Lesson path in their browser (`open <path>` on macOS) without reading it yourself; a row with no lesson has none.
4. **Cite** the row's source after following [owned-copies.md](owned-copies.md).
5. **Answer** their questions, taking any term from [vocabulary.md](vocabulary.md). Teach is done when they decide; then return to Steer.

<!-- BEGIN:skills-blocks-report-step@teach -->

**Report.** Run `bun <skill-dir>/dist/cli.mjs report add` with this use's facts, where `<skill-dir>` is the folder holding this `SKILL.md`:

- `--mode`: steer, review or teach, the mode you are ending.
- `--task-kind`: one of the kinds `report add --help` lists.
- `--rule` for each rule you applied and `--file` for each skill file you opened, repeated; a rule id is the code span that opens each Decide line, review checklist line and situations row.
- `--outcome clean`, or `--outcome gap` with `--gap` and `--gap-rule`: `missing-rule` (no rule covered the case; give the nearest rule), `wrong-rule` (a rule led you wrong), `unclear` (you could not apply a rule as written) or `not-reached` (a rule applied but you reached it too late or not at all).
- `--pushback disagreed` when the person or a reviewer disagreed with this skill's advice; otherwise `--pushback none`.
- `--note`: at most one plain sentence; no code, secrets or paths.

Done when it confirms or refuses. On a refusal, fix the named field once if the repair line says how; otherwise state the refusal in one line and finish. Records are written only by this command.

<!-- END:skills-blocks-report-step@teach -->

## Decide

- `decide.inject-clock` **Inject a clock; measure time inside the process being timed.** Code that sets its own timer takes the clock or budget as a parameter, since a test cannot control a literal timer; a parent timing a child's work reads late on a busy machine, and the test flakes.
- `decide.wait-on-event` **Wait on an event, or poll with a stated timeout,** in place of a sleep.
- `decide.failure-names-cause` **Make every failure name its cause and the command to rerun it.**
- `decide.own-data` **Give each test its own data.** Share only immutable fixtures.
- `decide.seam-volatile-only` **Give a seam only to volatile dependencies:** input and output, the clock, randomness, the environment. Inject them from one wiring point; use stable logic and the code under test as they are.
- `decide.guard-condition-alone` **Break each condition of a guard alone; watch for masking.** Each refusal case fails one condition, passes the rest and asserts its message. A list of bad values that all fail one check proves only that check, and `||` swapped for `&&` survives.
- `decide.positive-control` **Show a positive control before a negative claim:** the input you claim is ignored must change the result when nothing blocks it.
- `decide.honest-oracle` **Keep a changed oracle honest:** when you change a rule mirror, a model or a fake, show a planted bug in the code under test still goes red.
- `decide.independent-reader` **Read durable state through an independent reader,** not the writer's reply.
- `decide.cases-from-spec` **Derive cases from the spec before reading the code:** partitions, both sides of every boundary value, each exceptional input once.
- `decide.assert-every-output` **Assert every output the operation changes,** comparing whole results. Pin one the spec leaves silent as current behaviour, and name it in Unproved.
- `decide.calls-leaving-process` **Assert calls only on what leaves the process;** a stub supplies input.
- `decide.delete-when-redundant` **Delete a test only when it is proven redundant:** same guard, same failure, nothing new for a reader.

## Done

- Every new test was seen red against a seeded fault, one guard at a time.
- Each new refusal or bound has a planted fault proposed, or you say why not.
