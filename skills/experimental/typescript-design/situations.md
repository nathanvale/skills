# Situations

Find the row that matches what you see in the code.

Each row names the book or source that backs it. [sources.md](sources.md) holds the full list; read it only to refresh it. Before you cite a book, chapter, item or section from a row, read [owned-copies.md](owned-copies.md).

| You see | Reach for | Source | Lesson |
| --- | --- | --- | --- |
| A number with a unit: timeout, size, port, count | A branded type with one checking constructor | TypeScript Handbook, narrowing; Clausen, *Five Lines of Code*, 7.3; Vanderkam, *Effective TypeScript*, Item 64 | [0001](lessons/0001-branded-types-for-units.html) |
| An identifier passed between functions | A branded type | TypeScript Handbook; Vanderkam, Item 64 | [0002](lessons/0002-branded-types-for-identifiers.html) |
| Input from outside: arguments, environment, files, JSON, network; or an annotation on the result of `JSON.parse` or `response.json()` (a type assertion in disguise) | Parse `unknown` once into a readonly type | Alexis King, "Parse, don't validate"; Meyer, *Object-Oriented Software Construction*, 11.6; Vanderkam, Item 46; Pocock, *Total TypeScript*, Essential Types and Annotations | [0003](lessons/0003-parse-dont-validate.html) |
| A function that can fail in an expected way | A result union | TypeScript Handbook, narrowing; Vanderkam, Item 29 | [0004](lessons/0004-result-unions.html) |
| A value with modes or states; a `status` field beside optional `data?` and `error?` | A discriminated union and an exhaustiveness check; each member carries only its own fields | TypeScript Handbook, narrowing; typescript-eslint `switch-exhaustiveness-check`; Vanderkam, Items 34 and 59; Pocock, *Total TypeScript*, Unions, Literals and Narrowing | [0005](lessons/0005-discriminated-unions-and-exhaustiveness.html) |
| A boolean parameter | A named option or a union | Fowler, *Refactoring*, Remove Flag Argument | [0006](lessons/0006-named-options-over-boolean-flags.html) |
| A fixed set of strings | A literal union or an `as const` object | TypeScript Handbook | [0007](lessons/0007-literal-unions-over-enums.html) |
| The same shape written in two places within one concern | Derive one from the other (`Pick`, `typeof`) | TypeScript Handbook, creating types from types; Vanderkam, Item 15; Pocock, *Total TypeScript*, Deriving Types | [0008](lessons/0008-deriving-types-from-types.html) |
| A type a library uses but does not export, copied by hand | Derive it from the export: `Parameters<typeof fn>[n]`, `ReturnType<typeof fn>`, `Awaited<ReturnType<typeof fn>>`; a hand copy drifts when the library upgrades. Input from outside still parses once at the trust boundary | Pocock, *Total TypeScript*, Types You Don't Control; TypeScript Handbook, utility types | [0008](lessons/0008-deriving-types-from-types.html) |
| A runtime check the compiler should learn from | A type guard or an assertion function, kept tiny and tested: the compiler trusts its body as blindly as `as` | TypeScript Handbook, narrowing; Vanderkam, Item 22; Pocock, *Total TypeScript*, The Utils Folder | [0009](lessons/0009-type-guards-and-assertion-functions.html) |
| Logic that reads the clock, randomness, environment or files | Pass it in from one wiring point, typed by what the caller needs | van Deursen and Seemann, *Dependency Injection*, chapters 1 and 5 | [0010](lessons/0010-injecting-volatile-dependencies.html) |
| An invariant written in a comment | Remove it by design; else make the type system enforce it; else a test | Clausen, *Five Lines of Code*, 7.3; Vanderkam, Item 29 | [0011](lessons/0011-invariants-in-types-not-comments.html) |
| A rule a reviewer keeps repeating | A compiler option or a lint rule | typescript-eslint rules; Ford et al., *The Hard Parts*, fitness functions; Vanderkam, Items 2 and 5 | [0012](lessons/0012-compiler-and-lint-gates.html) |
| A complex type-level computation or a generic with one use | A plain named type; drop the type parameter; generate types if they must be complex | Vanderkam, Items 51 and 58 |  |
| A persisted or wire format (journal record, JSON output) derived from a domain type with `Pick` or `Omit` | Write the format out on its own; it must change on its own schedule | Pocock, *Total TypeScript*, Deriving Types (deriving against decoupling) |  |
| A value both annotated and `as const`, or a config that must be checked and stay literal | Decide in order: annotation, then `as const satisfies T`, then `as` last | Pocock, *Total TypeScript*, Annotations and Assertions; TypeScript 4.9 release notes | [0013](lessons/0013-annotation-satisfies-assertion.html) |
| A lookup table over a fixed set typed `Record<string, V>` | `Record<TheUnion, V>`, so a missing or extra key fails to compile | Pocock, *Total TypeScript*, Objects |  |
| A function, exported or internal, whose result crosses a module or trust boundary with no declared return type | Declare the return type; see **Declare** in [SKILL.md](SKILL.md) | Pocock, *Total TypeScript*, The Weird Parts; typescript-eslint `explicit-module-boundary-types` |  |
| A parsed value spread or serialised whole | Copy named fields; object types are open, so unknown runtime keys pass through | Pocock, *Total TypeScript*, The Weird Parts |  |
| `Omit` or `Pick` applied to a union | A distributive helper that maps each member, or restate the members | Pocock, *Total TypeScript*, Designing Your Types |  |
| An array parameter the function never mutates | `readonly T[]`; callers with either kind can pass | Pocock, *Total TypeScript*, Mutability |  |
| A shared generic helper whose inference callers rely on | Pin it with compile-time tests: expected-error lines and type-equality checks | Pocock, *Total TypeScript*, The Utils Folder |  |
| An async function passed where `() => void` is expected | Gate with `no-misused-promises` and `no-floating-promises`; a `void` callback drops the promise | typescript-eslint rules |  |
| A hand-written `.d.ts` or `declare global` for your own types | A normal ES module file and an explicit `import type` | Pocock, *Total TypeScript*, Modules, Scripts and Declaration Files |  |
