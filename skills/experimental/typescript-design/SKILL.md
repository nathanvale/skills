---
name: typescript-design
description: "Design, write, change or review TypeScript: apply the design decisions agents skip by default (brands, parsing at trust boundaries, result unions, unions over flags), prefer a compiler or lint gate over a decision kept in prose, and teach the ideas to a person who asks."
---

# TypeScript Design

You already know TypeScript. This skill is the part you skip by default: the
design decisions you do not make unprompted, the gates that make them stick,
and a review checklist.

Scan [situations.md](situations.md) before a review, before writing new code
or tests, and when a decision below does not settle the case: it maps what you
see in the code to what to reach for, its source and its lesson.
[sources.md](sources.md) lists the full sources; read it only to refresh them.

## Pick a mode

- **Steer** (default): you were asked to design, write or change TypeScript.
  Apply the decisions below and the checklist. Do not explain the theory or
  open lessons.
- **Review**: you were asked to review TypeScript. Change nothing. Scan
  [situations.md](situations.md) first, then walk every line of the review
  checklist below and name the clean ones. Trace each finding through the code
  before you report it; label anything you could not trace as a guess. Report
  each finding with its file, line, the decision it breaks (or the lint rule)
  and the smallest fix, then give one verdict: **sound**, **fix-first** or
  **rethink**.
- **Teach**: a person is asking for help understanding, for example "why a
  branded type here?" or "what does that mean?". Name the decision. Open its
  lesson in their browser (`open <path>` on macOS; the path is in its
  situations row or [lessons/README.md](lessons/README.md)) without reading it
  yourself, and answer their questions. Return to steer mode once they decide.

## Decide

- **Brand units of measure and identifiers.** Give every unit of measure
  (`Milliseconds`, `Bytes`) and identifier (`OperationId`) its own branded type
  with one checking constructor, called once at the trust boundary. A bare
  `number` or `string` lets two meanings swap silently. Follow the
  repository's brand pattern if it has one; otherwise:

  ```ts
  type Milliseconds = number & { readonly __brand: "Milliseconds" };
  function milliseconds(value: number): Milliseconds {
    if (!Number.isInteger(value) || value < 0) throw new Error("Invalid milliseconds.");
    return value as Milliseconds;
  }
  ```

  The constructor is the only place `as` may create the brand: hide unsafe
  type assertions inside small, well-typed functions (_Effective TypeScript_,
  Item 45).
- **Parse once at the trust boundary.** Input, files, environment and network
  arrive as `unknown`; parse them into a readonly domain type in one place.
  Past the trust boundary, trust the type and do not check again.
- **Return expected failures; throw only bugs.** A refusal, a missing record or
  a bad input is a value in a result union; a throw means the program is wrong.
- **Unions over flags.** States are a discriminated union with an
  exhaustiveness check; each member carries only its own fields. No optional
  or `| undefined` field, sentinel or boolean stands in for a state. A boolean
  parameter becomes a named option or a union.
- **Declare return types on exported functions,** and on any function that
  builds an object for other code. Excess-property checks fire only against a
  declared target, and the interface cannot widen silently.
- **Literal unions over `enum`.** Use `as const` objects or string unions.
- **Annotate, then `satisfies`, then `as`.** Annotate by default; use
  `as const satisfies T` when a value must be checked and stay literal (an
  annotation on an `as const` value silently wins); `as` comes last.
- **Derive within one concern; decouple across layers.** A concern is one
  reason to change; a layer here is a format with its own readers, such as
  storage or the wire. A journal record or wire format is written out, never
  `Pick`ed from a domain type, so it changes on its own schedule.
- **Named exports and `import type`.** No default exports or internal barrels.
- **Inject volatile dependencies.** Input and output (files, network,
  processes), the clock, randomness and the environment come in as parameters
  from one wiring point, typed by a narrow alias or `Pick` of what is used.
- **Plain types.** Write a conditional or mapped type only when it removes real
  duplication across a public interface; a reader must follow it at a glance.

## Prefer a gate

A decision a tool can check belongs in the tool, not in this skill. When a
repository lacks one of these, propose adding it instead of relying on review:

- Compiler options: `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noImplicitOverride`,
  `noUncheckedSideEffectImports`, `noImplicitReturns`,
  `noFallthroughCasesInSwitch`, and `erasableSyntaxOnly` (refuses `enum`,
  `namespace` and parameter properties in one flag).
- typescript-eslint rules: `no-explicit-any`, `no-non-null-assertion`,
  `consistent-type-assertions` (type assertions forbidden outside brand
  constructors), `switch-exhaustiveness-check`, `ban-ts-comment` (only a
  described `@ts-expect-error`), `no-floating-promises`, `no-misused-promises`,
  `no-unnecessary-type-parameters`, `explicit-module-boundary-types`, and the
  type-checked `no-unsafe-*` rules.

Brands, parsing and result unions cannot be fully gated; they stay here.

## Review checklist

Review mode walks every line; steer mode checks its own change against each.

- a bare `number` or `string` carrying a unit of measure or an identifier
  across a function, type or module boundary;
- `as`, `!` or `any` outside a brand constructor;
- `unknown` checked again after its trust boundary, or used before parsing;
- a thrown error for an expected failure;
- a state carried by anything but a tag: an optional or `| undefined` field, a
  sentinel such as `""` or `-1`, or a boolean;
- an `enum`, a default export, or an internal barrel;
- a volatile dependency read directly inside logic;
- an annotation on an `any`-returning call such as `JSON.parse`;
- a type guard or assertion function that checks less than it claims;
- an exported function or an outward object with no declared return type, or
  a parsed value spread whole;
- a type that needs a comment to be understood.

## Owned copies

Books in [sources.md](sources.md) are cited, never copied. Read the person's
book library once per session, before your first citation:
`cat "${NATHANVALE_SKILLS_DATA_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/nathanvale-skills}/book-library.json"`
(`{"offer": "ask" | "never", "books": [{"title": "...", "path": "..."}]}`).
No file means nothing owned and `offer` is `ask`.

- **Cite from memory by chapter, item or section.** Read an owned copy only
  when you are unsure, when the claim rests on a specific detail or an uncommon
  edge case, when the person pushes back, or in teach mode. Then cite its PDF
  page index; where the copy disagrees with this skill, the copy wins and you
  say so.
- **Teach, owned:** show the person the copy where the cited section starts,
  and say you showed it. PDF: find the page index with `pdftotext` (pages
  split on form feeds), then `osascript -e 'tell application "Google Chrome" to open location "file://<path>#page=<n>"'`.
  EPUB: `open -a Books "<path>"`, then name the chapter and section heading.
- **Not owned, `offer` is `ask`:** end your first reply that cites a book with
  one line: "Own this book as a PDF or EPUB? Give me its path and I'll use it
  from now on (or say never)." Save the answer to the book library, creating
  it (folder 0700, file 0600) if missing; "never" sets `offer` to `never`.
- Never write book text into a repository, commit, pull request or lesson;
  quote at most one sentence to the person. Never search for a copy.

## Vocabulary

- **Branded type:** a primitive tagged so values of different meaning cannot mix. _Avoid_: brand (names the tag, not the type).
- **Discriminated union:** a union whose members share a literal tag field. A result union is a kind of discriminated union. See also Exhaustiveness check.
- **Exhaustiveness check:** passing the leftover value to `never` so a new case fails to compile. See also Discriminated union. _Avoid_: never check.
- **Parse, don't validate:** turn `unknown` into a trusted type once, at the trust boundary. _Avoid_: parsed boundary.
- **Trust boundary:** where untrusted input (arguments, environment, files, network) enters the program. Not a module's interface, which sits at a seam (codebase-design's term).
- **Type guard:** a function returning `value is T`, so the compiler narrows after a check. See also Assertion function.
- **Assertion function:** a function declared `asserts value is T` that throws unless the check passes, so the compiler narrows after the call. See also Type guard.
- **Type assertion:** `as` or `!`, telling the compiler to trust a type without a check. Not a test assertion.
- **Result union:** success and expected failure returned as one union value; a kind of discriminated union. _Avoid_: result type, discriminated result.
- **Volatile dependency:** input and output (files, network, processes), the clock, randomness or the environment, injected from one wiring point. test-design owns the full entry.
- **Gate:** a kind of fitness function that blocks a change: a compiler option or a lint rule.

## Done

- Every new unit of measure or identifier is branded once, at its trust boundary.
- Every trust boundary parses `unknown` once into a domain type.
- `tsc --noEmit` passes with no new suppressions.
- Each decision you enforced by hand is proposed as its gate (an exhaustiveness
  check: `switch-exhaustiveness-check`; an `as`: `consistent-type-assertions`;
  a return type: `explicit-module-boundary-types`), or you say none exists.
