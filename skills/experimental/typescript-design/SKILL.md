---
name: typescript-design
description: "Design, write, change or review TypeScript: apply the design decisions agents skip by default (brands, parsing at trust boundaries, result unions, unions over flags), prefer a compiler or lint gate over a decision kept in prose, and teach the ideas to a person who asks."
---

# TypeScript Design

- **Situations:** scan [situations.md](situations.md) before a review, before writing new code or tests, and when a decision below does not settle the case: it maps what you see in the code to what to reach for.
- **Citing a book, chapter, item or section** (any mode): first follow [owned-copies.md](owned-copies.md).
- **Gates:** after every finding, change or teach answer, name the [gates.md](gates.md) gate that would hold it.

## Steer (default)

You were asked to design, write or change TypeScript.

1. **Apply** every decision under Decide to the code.
2. **Update** every reader of what you changed, tests included: search for the old names; list any you cannot see. Test edits follow test-design.
3. **Check** your change against every line of [review-checklist.md](review-checklist.md).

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

You were asked to review TypeScript.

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

A person asks for help understanding, for example "why a branded type here?" or "what does that mean?".

1. **Name** the decision and its situations row.
2. **Show** its lesson: open the row's Lesson path in their browser (`open <path>` on macOS) without reading it yourself; a row with no lesson has none.
3. **Cite** the row's source after following [owned-copies.md](owned-copies.md).
4. **Answer** their questions, taking any term from [vocabulary.md](vocabulary.md). Teach is done when they decide; then return to Steer.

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

- `decide.brand` **Brand** every unit of measure (`Milliseconds`, `Bytes`) and identifier (`OperationId`), so swapping two of them fails to compile (_Effective TypeScript_, Item 64); two fields of one unit stay apart by name. A brand comes only from a verifying type guard, called once at the trust boundary; never from `as`. Follow the repository's brand pattern if it has one; otherwise:

  ```ts
  type Milliseconds = number & { readonly __brand: "Milliseconds" };
  function isMilliseconds(value: number): value is Milliseconds {
    return Number.isInteger(value) && value >= 0;
  }
  ```

- `decide.parse` **Parse** at the trust boundary, where arguments, environment, files and network enter: they arrive as `unknown` and become a readonly domain type in one place, through the repository's schema library if it has one, inferring the type. Past it, trust the type. Copy named fields out of a parsed value.
- `decide.return-failures` **Return** expected failures; throw only bugs. An expected failure is one a caller can act on: a refusal or a bad input is returned as a value in a result union.
- `decide.tag` **Tag** every state: a discriminated union, each member carrying only its own fields; every `switch` on the tag ends in `default: { const unhandled: never = value; }`, so a new member fails to compile. Only the tag carries state, never an optional field, sentinel or boolean. Build shapes so an illegal value cannot exist (`[T, ...T[]]` for non-empty, `start` plus `duration` for a range), but keep `T[]` until the loose type forces a `!`, a cast or a "never happens" throw. Pass an options object, not positional arguments, off hot paths; a boolean parameter becomes a named option, and a fixed string set a literal union or `as const` object, never an `enum`.
- `decide.declare-returns` **Declare** return types at module and trust boundaries, including internal helpers whose results cross them: excess-property checks fire only against a declared target. Annotate by default; write `as const satisfies T` for a value that must be checked and stay literal, since an annotation widens it; `as` comes last.
- `decide.inject` **Inject** volatile dependencies: input and output (files, network, processes), the clock, randomness and the environment come in as parameters from one wiring point, typed by a narrow `Pick` of what is used.
- `decide.plain-types` **Plain** types a reader follows at a glance: a conditional or mapped type only where it removes real duplication across a public interface. Derive within one concern; spell a storage or wire format out in full, so it changes alone. Use named exports and `import type`, imported from the defining module.

## Done

- Every new unit of measure or identifier is branded once, at its trust boundary.
- Every trust boundary parses `unknown` once into a domain type.
- `tsc --noEmit` passes with no new suppressions, or you say why it did not run.
- Each decision you enforced by hand is proposed as its gate (an exhaustiveness check: `switch-exhaustiveness-check`; an `as`: `consistent-type-assertions`; a return type: `explicit-module-boundary-types`), or you say none exists.
