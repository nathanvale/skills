---
name: typescript-design
description: "Write, change or review TypeScript: apply the design decisions agents skip by default (brands, parsed boundaries, result types, unions over flags) and prefer a compiler or lint gate over a rule in prose."
---

# TypeScript Design

Use when writing, changing or reviewing TypeScript.

You already know TypeScript. This skill lists only the decisions you tend not
to make on your own, and the gates that make them stick. The baseline is the
TypeScript Handbook and Alexis King's "Parse, don't validate"; apply them, do
not restate them.

## When you see this, reach for that

| You see | Reach for | Why |
| --- | --- | --- |
| A number with a unit: timeout, size, port, count | A branded type | `wait(5)` hides seconds or milliseconds; a brand cannot be swapped |
| An identifier passed between functions | A branded type | Two `string` ids swap silently |
| Input from outside: arguments, environment, files, JSON, network | Parse `unknown` once into a readonly type | Later code trusts the type |
| A function that can fail in an expected way | A result union | The caller must handle the failure; a throw hides it |
| A value with modes or states | A discriminated union and a `never` check | Contradictory states cannot be built; a new state fails to compile |
| A boolean parameter | A named option or a union | `run(true, false)` cannot be read |
| A fixed set of strings | A literal union or an `as const` object | Typos fail to compile |
| The same shape written in two places | Derive one from the other (`Pick`, `typeof`) | They cannot drift |
| A runtime check the compiler should learn from | A type guard or an assertion function | Narrowing without `as` |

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

  The constructor is the only place `as` may create the brand.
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
- **Named exports and `import type`.** No default exports; no internal barrel
  files.
- **Plain types.** Write a conditional or mapped type only when it removes real
  duplication at a boundary. A reader, human or agent, must follow it at a
  glance.

## Prefer a gate

A rule a tool can check belongs in the tool, not in this skill. When a
repository lacks one of these, propose adding it instead of relying on review:

- Compiler options: `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noImplicitOverride`,
  `noUncheckedSideEffectImports`.
- typescript-eslint rules: `no-explicit-any`, `no-non-null-assertion`,
  `consistent-type-assertions` (no assertions outside brand constructors),
  `switch-exhaustiveness-check`, and the type-checked `no-unsafe-*` rules.

Brands, parsed boundaries and result types cannot be fully gated. They stay
here.

## Review checklist

For each changed line, report the file, line, rule and smallest fix:

- a bare `number` or `string` carrying a unit or an identifier;
- `as`, `!` or `any` outside a brand constructor;
- `unknown` checked again after its boundary, or used before parsing;
- a thrown error for an expected failure;
- optional fields or booleans standing in for a state;
- an `enum`, a default export, or an internal barrel;
- a type that needs a comment to be understood.

## Done

- Every new unit or identifier is branded at creation.
- Every boundary parses `unknown` once into a domain type.
- `tsc --noEmit` passes with no new suppressions.
- Any rule you enforced by hand that a tool could enforce is proposed as a gate.
