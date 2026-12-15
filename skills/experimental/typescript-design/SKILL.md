---
name: typescript-design
description: "Design, write, change or review TypeScript: apply the design decisions agents skip by default (brands, parsing at trust boundaries, result unions, unions over flags), prefer a compiler, fallow or lint gate over a decision kept in prose, and teach the ideas to a person who asks."
---

# TypeScript Design

- **Situations:** scan [situations.md](situations.md) before review, new code or tests, or when no decision below applies.
- **Citing a book, chapter, item or section** (any mode): first follow [owned-copies.md](owned-copies.md).
- **Gates:** after every finding, change or teach answer, name the [gates.md](gates.md) gate holding it.

## Steer (default)

Design, write or change TypeScript.

1. **Apply** every Decide decision.
2. **Update** every reader of changed code, tests included: search old names; list unseen readers. Test edits follow test-design.
3. **Check** against every line of [review-checklist.md](review-checklist.md).

<!-- BEGIN:skills-blocks-steer-mode-done -->

Steer is done when your final reply gives the result of every line of Done and names the gate you added or proposed.

<!-- END:skills-blocks-steer-mode-done -->

<!-- BEGIN:skills-blocks-report-step@steer -->

**Report.** Follow [report.md](report.md).

<!-- END:skills-blocks-report-step@steer -->

## Review

Review TypeScript.

<!-- BEGIN:skills-blocks-review-mode -->

Change nothing. Open [review-checklist.md](review-checklist.md) and walk every line of it, one at a time.

Trace each finding through the code before you report it. A defect visible in the code itself, such as a timer not cleared in `finally`, is traced; label as a guess only a claim that needs runtime behaviour you could not check.

Report each finding with its file, line, traced or guess, the checklist line it hits, the smallest fix and any gate that would hold it. Then give one verdict: **sound**, **fix-first** or **rethink**.

Review is done when your reply names every line of review-checklist.md as a finding or as clean.

<!-- END:skills-blocks-review-mode -->

<!-- BEGIN:skills-blocks-report-step@review -->

**Report.** Follow [report.md](report.md).

<!-- END:skills-blocks-report-step@review -->

## Teach

Explain a decision or term when asked.

1. **Name** the decision and its situations row.
2. **Show** its lesson: open the row's Lesson path in their browser (`open <path>` on macOS) without reading it; skip if none.
3. **Cite** the row's source after following [owned-copies.md](owned-copies.md).
4. **Answer** using [vocabulary.md](vocabulary.md) terms. Teach is done when they decide; then return to Steer.

<!-- BEGIN:skills-blocks-report-step@teach -->

**Report.** Follow [report.md](report.md).

<!-- END:skills-blocks-report-step@teach -->

## Decide

- `decide.brand` **Brand** units (`Milliseconds`, `Bytes`) and identifiers (`OperationId`) so swaps fail to compile (_Effective TypeScript_, Item 64); same-unit fields stay apart by name. Brand only via a checking parser (preferred when callers need the failure reason) or type guard at the boundary, never `as`. Follow the repository's brand pattern; otherwise:

  ```ts
  declare const __brand: unique symbol;
  type Milliseconds = number & { readonly [__brand]: "Milliseconds" };
  function isMilliseconds(v: number): v is Milliseconds { return Number.isInteger(v) && v >= 0; }
  function parseMilliseconds(v: unknown): { ok: true; value: Milliseconds } | { ok: false; reason: string } {
    return typeof v === "number" && isMilliseconds(v) ? { ok: true, value: v } : { ok: false, reason: "invalid ms" };
  }
  ```

- `decide.parse` **Parse** so every check keeps its proof in a stricter readonly type (from `unknown` or loose `string`/`T[]`), using the repository's schema library when present. Return the refined value or a result union, never a `void` or plain `boolean` validator. Staged typed passes (`Raw` to `Parsed` to `Resolved`) are fine before side effects. Past the parser, trust the type and copy named fields.
- `decide.return-failures` **Return** expected failures; throw only bugs. An expected failure is one a caller can act on: a refusal or bad input returns in a result union.
- `decide.tag` **Tag** every state with a discriminated union whose members carry only their own fields; end every union `switch` in `default: { const unhandled: never = value; return unhandled; }`. Never encode state in an optional field, sentinel or boolean. Make illegal states unrepresentable (`[T, ...T[]]`, `start` plus `duration`, deriving redundant fields instead of storing denormalized copies) and strengthen inputs over weakened `| undefined` outputs; keep `T[]` only until it forces `!`, a cast, a "never happens" throw or a weakened return. Use an options object off hot paths, named options over booleans, and literal unions or `as const` objects over `enum`.
- `decide.declare-returns` **Declare** return types at module and trust boundaries, including internal helpers whose results cross them: excess-property checks fire only against a declared target. Annotate by default; write `as const satisfies T` for a value that must be checked and stay literal, since an annotation widens it; `as` comes last.
- `decide.inject` **Inject** volatile dependencies: input and output (files, network, processes), the clock, randomness and the environment come in as parameters from one wiring point, typed by a narrow `Pick` of what is used.
- `decide.plain-types` **Plain** types a reader follows at a glance: a conditional or mapped type only where it removes real duplication across a public interface. Derive within one concern; spell a storage or wire format out in full, so it changes alone. Use named exports and `import type`, imported from the defining module.

## Done

- Every new unit of measure or identifier is branded once, at its trust boundary.
- Every trust boundary parses `unknown` once into a domain type.
- `tsc --noEmit` passes with no new suppressions, or you say why it did not run.
- Each decision you enforced by hand is proposed as its gate (an exhaustiveness check: `switch-exhaustiveness-check`; an `as`: `consistent-type-assertions`; a return type: `explicit-module-boundary-types`), or you say none exists.
