---
name: typescript-design
description: "Write, change or review TypeScript: apply the design decisions agents skip by default (brands, parsed boundaries, result types, unions over flags), prefer a compiler or lint gate over a rule in prose, and teach the ideas to a person who asks."
---

# TypeScript Design

You already know TypeScript. This skill is the part you skip by default: the
design decisions you do not make unprompted, the gates that make them stick,
and a review checklist. [situations.md](situations.md) maps what you see in the
code to the decision and the source behind it. [sources.md](sources.md) lists
those sources.

## Pick a mode

- **Steer** (default): you were asked to write, change or review TypeScript.
  Apply the decisions below and the checklist. Do not explain the theory or
  open lessons.
- **Teach**: a person is asking for help understanding, for example "why a
  branded type here?" or "what does that mean?". Name the decision, open the
  matching lesson from [lessons/README.md](lessons/README.md) in their browser
  (`open <path>` on macOS), and answer their questions. Return to steer mode
  once they decide.

## Decide

- **Brand units and identifiers.** Give every unit (`Milliseconds`, `Bytes`)
  and identifier (`OperationId`) its own branded type with one constructor that
  checks the value. A bare `number` or `string` lets two meanings swap silently.

  ```ts
  type Milliseconds = number & { readonly __brand: "Milliseconds" };
  function milliseconds(value: number): Milliseconds {
    if (!Number.isInteger(value) || value < 0) throw new Error("Invalid milliseconds.");
    return value as Milliseconds;
  }
  ```

  The constructor is the only place `as` may create the brand: hide unsafe
  assertions inside small, well-typed functions (*Effective TypeScript*,
  Item 45).
- **Parse once at the boundary.** Input, files, environment and network arrive
  as `unknown`; parse them into a readonly domain type in one place. Past the
  boundary, trust the type and do not check again.
- **Return expected failures; throw only bugs.** A refusal, a missing record or
  a bad input is a value in a discriminated result. A thrown error means the
  program is wrong.
- **Unions over flags.** States are a discriminated union with an exhaustive
  `never` check, never optional fields or boolean flags that can contradict
  each other. A boolean parameter becomes a named option or a union.
- **Literal unions over `enum`.** Use `as const` objects or string unions.
- **Annotate, then `satisfies`, then `as`.** Annotate by default. Use
  `as const satisfies T` when a value must be checked and stay literal; an
  annotation on an `as const` value silently wins. `as` comes last.
- **Derive within one concern; decouple across layers.** A journal record or
  wire format is written out, never `Pick`ed from a domain type, so it changes
  on its own schedule.
- **Named exports and `import type`.** No default exports; no internal barrel
  files.
- **Inject volatile dependencies.** The clock, randomness, environment and
  file system come in as parameters from one wiring point; a narrow type alias
  or `Pick` describes what the caller needs.
- **Plain types.** Write a conditional or mapped type only when it removes real
  duplication at a boundary. A reader, human or agent, must follow it at a
  glance.

## Prefer a gate

A rule a tool can check belongs in the tool, not in this skill. When a
repository lacks one of these, propose adding it instead of relying on review:

- Compiler options: `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noImplicitOverride`,
  `noUncheckedSideEffectImports`, `noImplicitReturns`,
  `noFallthroughCasesInSwitch`, and `erasableSyntaxOnly` (refuses `enum`,
  `namespace` and parameter properties in one flag).
- typescript-eslint rules: `no-explicit-any`, `no-non-null-assertion`,
  `consistent-type-assertions` (assertions forbidden outside brand
  constructors), `switch-exhaustiveness-check`, `ban-ts-comment` (only a
  described `@ts-expect-error`), `no-floating-promises`, `no-misused-promises`,
  `no-unnecessary-type-parameters`, and the type-checked `no-unsafe-*` rules.

Brands, parsed boundaries and result types cannot be fully gated. They stay
here.

## Review checklist

When asked to review TypeScript, report each finding with its file, line, rule
and smallest fix:

- a bare `number` or `string` carrying a unit or an identifier;
- `as`, `!` or `any` outside a brand constructor;
- `unknown` checked again after its boundary, or used before parsing;
- a thrown error for an expected failure;
- optional fields or booleans standing in for a state;
- an `enum`, a default export, or an internal barrel;
- a volatile dependency read directly inside logic;
- an annotation on an `any`-returning call such as `JSON.parse`;
- a type guard or assertion function that checks less than it claims;
- an outward object built with no declared return type, or a parsed value
  spread whole;
- a type that needs a comment to be understood.

## Your own copy

The books in [sources.md](sources.md) are cited, never copied. The first time
in a session that you cite a book, add one line: "If you own this book as a PDF
or EPUB, give me its path and I'll check it as we go."

- **Steer:** before a finding that rests on the book, read the cited section in
  the user's copy (`pdftotext`, or unzip the EPUB and search its XHTML). Where
  it disagrees with this skill, the copy wins; say so.
- **Teach:** tell them where to open it beside the lesson: the page for a PDF,
  the chapter and section heading for an EPUB.
- Never write book text into a file, commit, pull request or lesson; quote at
  most one sentence to the owner. Never search the disk or the cloud for a copy.

## Vocabulary

- **Branded type:** a primitive tagged so values of different meaning cannot mix.
- **Discriminated union:** a union whose members share a literal tag field.
- **Exhaustiveness check:** passing the leftover value to `never` so a new case fails to compile.
- **Parse, don't validate:** turn `unknown` into a trusted type once, at the boundary.
- **Type guard:** a function returning `value is T`, so the compiler narrows after a check.
- **Result type:** success and expected failure returned as one union value.

## Done

- Every new unit or identifier is branded at creation.
- Every boundary parses `unknown` once into a domain type.
- `tsc --noEmit` passes with no new suppressions.
- Any rule you enforced by hand that a tool could enforce is proposed as a gate.
