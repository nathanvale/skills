# Situations

Find the row that matches what you see in the code. Each row names its source;
see [sources.md](sources.md).

| You see | Reach for | Source | Lesson |
| --- | --- | --- | --- |
| A number with a unit: timeout, size, port, count | A branded type with one checking constructor | TypeScript Handbook, narrowing; Clausen, *Five Lines of Code*, 7.3; Vanderkam, *Effective TypeScript*, Item 64 | [0001](lessons/0001-branded-types-for-units.html) |
| An identifier passed between functions | A branded type | TypeScript Handbook; Vanderkam, Item 64 | [0002](lessons/0002-branded-types-for-identifiers.html) |
| Input from outside: arguments, environment, files, JSON, network | Parse `unknown` once into a readonly type | Alexis King, "Parse, don't validate"; Meyer, *Object-Oriented Software Construction*, 11.6; Vanderkam, Item 46 | [0003](lessons/0003-parse-dont-validate.html) |
| A function that can fail in an expected way | A result union | TypeScript Handbook, narrowing; Vanderkam, Item 29 | [0004](lessons/0004-result-unions.html) |
| A value with modes or states | A discriminated union and a `never` check | TypeScript Handbook, narrowing; typescript-eslint `switch-exhaustiveness-check`; Vanderkam, Items 34 and 59 | [0005](lessons/0005-discriminated-unions-and-exhaustiveness.html) |
| A boolean parameter | A named option or a union | Fowler, *Refactoring*, Remove Flag Argument | [0006](lessons/0006-named-options-over-boolean-flags.html) |
| A fixed set of strings | A literal union or an `as const` object | TypeScript Handbook | [0007](lessons/0007-literal-unions-over-enums.html) |
| The same shape written in two places | Derive one from the other (`Pick`, `typeof`) | TypeScript Handbook, creating types from types; Vanderkam, Item 15 | [0008](lessons/0008-deriving-types-from-types.html) |
| A runtime check the compiler should learn from | A type guard or an assertion function | TypeScript Handbook, narrowing; Vanderkam, Item 22 | [0009](lessons/0009-type-guards-and-assertion-functions.html) |
| Logic that reads the clock, randomness, environment or files | Pass it in from one wiring point, typed by what the caller needs | van Deursen and Seemann, *Dependency Injection*, chapters 1 and 5 | [0010](lessons/0010-injecting-volatile-dependencies.html) |
| An invariant written in a comment | Remove it by design; else make the type system enforce it; else a test | Clausen, *Five Lines of Code*, 7.3; Vanderkam, Item 29 | [0011](lessons/0011-invariants-in-types-not-comments.html) |
| A rule a reviewer keeps repeating | A compiler option or a lint rule | typescript-eslint rules; Ford et al., *The Hard Parts*, fitness functions; Vanderkam, Items 2 and 5 | [0012](lessons/0012-compiler-and-lint-gates.html) |
| A complex type-level computation or a generic with one use | A plain named type; drop the type parameter; generate types if they must be complex | Vanderkam, Items 51 and 58 |  |
