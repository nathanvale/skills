# Vocabulary

Use these terms in code review and in findings, so a person and an agent name
the same thing. Each row names the rule it maps to.

| Term | Meaning in one line | Rule |
| --- | --- | --- |
| Discriminated union | A union whose members share a literal tag field, so narrowing on the tag picks one member. | [modelling-and-boundaries.md](modelling-and-boundaries.md#modelling-with-types) |
| Exhaustiveness check | Passing the leftover value to a `never` parameter so a new union member fails to compile. | [modelling-and-boundaries.md](modelling-and-boundaries.md#modelling-with-types) |
| Illegal state | A value the type allows but the domain does not, such as `loading: true` with an `error`. | [modelling-and-boundaries.md](modelling-and-boundaries.md#modelling-with-types) |
| Branded type | A primitive tagged with a phantom field, so a `Milliseconds` cannot be passed where a `Bytes` is expected. | [modelling-and-boundaries.md](modelling-and-boundaries.md#modelling-with-types) |
| Literal type | A type that is one exact value, kept with `as const` or checked with `satisfies`. | [modelling-and-boundaries.md](modelling-and-boundaries.md#modelling-with-types) |
| Boundary | The point where data from outside the program (input, files, network) enters typed code. | [modelling-and-boundaries.md](modelling-and-boundaries.md) |
| Parse, don't validate | Turn `unknown` into a narrow trusted type once at the boundary, instead of re-checking it later. | [modelling-and-boundaries.md](modelling-and-boundaries.md) |
| Type guard | A function returning `value is T`, so the compiler narrows after a runtime check. | [modelling-and-boundaries.md](modelling-and-boundaries.md) |
| Assertion function | A function declared `asserts value is T` that throws when the check fails. | [modelling-and-boundaries.md](modelling-and-boundaries.md) |
| Type assertion | `value as T`: a claim the compiler believes without checking. | [anti-patterns.md](anti-patterns.md) |
| Result type | A union of success and expected failure returned as a value, instead of thrown. | [errors-and-async.md](errors-and-async.md) |
| Strictness flag | A compiler option that turns a class of mistakes into errors, such as `noUncheckedIndexedAccess`. | [strictness-and-modules.md](strictness-and-modules.md) |
| Type-only import | `import type`, erased from output, so a type never loads a module at run time. | [strictness-and-modules.md](strictness-and-modules.md) |
| Mapped type | A type built by transforming each key of another type, as `Partial` and `Readonly` do. | [type-level-and-structure.md](type-level-and-structure.md) |
| Conditional type | A type-level `if`, written `A extends B ? X : Y`, often with `infer`. | [type-level-and-structure.md](type-level-and-structure.md) |
