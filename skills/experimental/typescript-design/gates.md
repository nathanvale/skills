# Gates

A gate holds a decision better than review does. Propose each one below that the repository lacks. Brands, parsing and result unions stay in [SKILL.md](SKILL.md), since no tool fully holds them.

<!-- BEGIN:skills-blocks-gate-order -->

Choose each gate from the cheapest tool that already owns the check, in this order:

1. **Compiler:** types and compiler options.
2. **Fallow:** anything the import graph decides. Use `rulePacks` (`fallow/policy-violation`) for banned imports, calls or exports, `boundaries` (`fallow/boundary-violation`) for layer or zone rules, and built-in checks for import cycles, unused exports, files and dependencies, duplication and complexity.
3. **`turbo boundaries`:** imports between workspace packages.
4. **Lint:** type-aware lint checks that the compiler and fallow cannot own (such as floating promises, misused promises and unsafe `any`), and one-file syntax shapes that none of the above can see.
5. **Test:** runtime behaviour.

Never write a lint rule for what the compiler or fallow already holds. For example, a banned module import belongs in a fallow rule pack or boundary, not `no-restricted-imports`.

<!-- END:skills-blocks-gate-order -->

- Compiler options: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noImplicitOverride`, `noUncheckedSideEffectImports`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `erasableSyntaxOnly` (refuses `enum`, `namespace` and parameter properties in one flag), and `isolatedDeclarations` (for library or monorepo package boundaries that enable `declaration` or `composite`, unlocking parallel `.d.ts` emit in TypeScript 7.x alongside `explicit-module-boundary-types`).
- typescript-eslint rules: `no-explicit-any`, `no-non-null-assertion`, `consistent-type-assertions` with `assertionStyle: "never"` (refuses every type assertion except `as const`; the rule has no allowlist, so one override scoped by `files` turns it off for the module that holds the brand constructors, and review checks that list names nothing else), `switch-exhaustiveness-check`, `ban-ts-comment` (only a described `@ts-expect-error`), `no-floating-promises`, `no-misused-promises`, `no-unnecessary-type-parameters`, `explicit-module-boundary-types`, and the type-checked `no-unsafe-*` rules.
