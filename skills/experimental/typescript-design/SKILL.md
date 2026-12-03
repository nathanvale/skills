---
name: typescript-design
description: "Write, refactor, or review TypeScript: strict compiler contracts, domain type modelling, untrusted boundaries, typed errors and async, module structure, restrained type-level code, and diff anti-pattern checks."
---

# TypeScript Design

Use when writing, changing, or reviewing TypeScript code, configuring
`tsconfig.json`, or auditing a TypeScript diff for type-safety anti-patterns.

## Route

1. Inspect the repository's `tsconfig.json` (and any base configuration it
   extends) so you know which compiler guarantees are active.
2. Read only the reference files that match the task:
   - Compiler options, `tsconfig.json` setup, exports, imports, or barrel files:
     read [strictness-and-modules.md](references/strictness-and-modules.md).
   - Domain types, unions, exhaustiveness, branded primitives, immutability,
     literal narrowing, or untrusted input boundaries:
     read [modelling-and-boundaries.md](references/modelling-and-boundaries.md).
   - Expected failure results, exceptions, `Promise` rejections, `async`/`await`,
     or top-level `await`:
     read [errors-and-async.md](references/errors-and-async.md).
   - Utility types, mapped or conditional types, `infer`, or choosing between
     functions and classes:
     read [type-level-and-structure.md](references/type-level-and-structure.md).
   - Reviewing a diff or auditing existing TypeScript code:
     read [anti-patterns.md](references/anti-patterns.md).
   - Naming a finding or agreeing terms with a person:
     read [vocabulary.md](references/vocabulary.md).
3. Apply the rules in the selected references. When reviewing, check every
   changed line against [anti-patterns.md](references/anti-patterns.md) and
   report exact file paths, line numbers, the violated rule, and the smallest
   type-safe replacement.

## Core principles

- Treat the TypeScript compiler as a contract, not a linter. Enable strict
  checks and let types carry invariants so tests and reviewers do not have to.
- Parse untrusted data once at the boundary into a narrow, immutable domain
  type. Code past the boundary trusts the types without re-checking.
- Model states and units explicitly. Prefer discriminated unions over boolean
  flags, branded primitives over raw `string` or `number`, and `readonly` data
  over mutable objects.
- Return typed result values for expected failures. Reserve thrown exceptions
  for programmer bugs and unrecoverable startup faults.
- Keep types readable by both humans and agents. Reach for type-level
  programming only when it removes real duplication at a boundary; prefer plain
  named types everywhere else.
- Say it in a name or a type rather than a comment or a type assertion.

## Provenance

Read [sources.md](references/sources.md) only when checking rule provenance or
refreshing TypeScript version notes.

## Done

- Every touched boundary parses `unknown` into a narrow, validated type without
  `any` or unsafe `as` casts.
- Every new state machine or domain result uses a discriminated union with
  exhaustive handling.
- Compiler checks (`tsc --noEmit`) pass with no new suppressions.
- When reviewing a diff, every finding names the file, line, rule, and direct
  fix.
