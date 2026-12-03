# Gates

A gate holds a decision better than review does. Propose each one below that the repository lacks. Brands, parsing and result unions stay in [SKILL.md](SKILL.md), since no tool fully holds them.

- Compiler options: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noImplicitOverride`, `noUncheckedSideEffectImports`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, and `erasableSyntaxOnly` (refuses `enum`, `namespace` and parameter properties in one flag).
- typescript-eslint rules: `no-explicit-any`, `no-non-null-assertion`, `consistent-type-assertions` with `assertionStyle: "never"` (refuses every type assertion except `as const`; the rule has no allowlist, so one override scoped by `files` turns it off for the module that holds the brand constructors, and review checks that list names nothing else), `switch-exhaustiveness-check`, `ban-ts-comment` (only a described `@ts-expect-error`), `no-floating-promises`, `no-misused-promises`, `no-unnecessary-type-parameters`, `explicit-module-boundary-types`, and the type-checked `no-unsafe-*` rules.
