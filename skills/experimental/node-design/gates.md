# Gates

A gate holds a decision better than review does. Propose each one below that the repository lacks.

<!-- BEGIN:skills-blocks-gate-order -->

Choose each gate from the cheapest tool that already owns the check, in this order:

1. **Compiler:** types and compiler options.
2. **Fallow:** anything the import graph decides. Use `rulePacks` (`fallow/policy-violation`) for banned imports, calls or exports, `boundaries` (`fallow/boundary-violation`) for layer or zone rules, and built-in checks for import cycles, unused exports, files and dependencies, duplication and complexity.
3. **`turbo boundaries`:** imports between workspace packages.
4. **Lint:** type-aware lint checks that the compiler and fallow cannot own (such as floating promises, misused promises and unsafe `any`), and one-file syntax shapes that none of the above can see.
5. **Test:** runtime behaviour.

Never write a lint rule for what the compiler or fallow already holds. For example, a banned module import belongs in a fallow rule pack or boundary, not `no-restricted-imports`.

<!-- END:skills-blocks-gate-order -->

- Compiler: `verbatimModuleSyntax`, `noUncheckedSideEffectImports`, and `allowImportingTsExtensions` (for `.ts` imports on Bun with `noEmit` or `emitDeclarationOnly`; use `rewriteRelativeImportExtensions` when `tsc` emits JavaScript).
- Fallow: cycle checks (`circular-dependencies`), and `rulePacks` (`fallow/policy-violation`) for `banned-call` on `*.pipe`, `Promise.race` outside the shared bounded-wait helper (`exclude`), and `process.exit` outside one host file (`exclude`), plus `banned-export` on `default` (`export default`).
- Lint: `@typescript-eslint/return-await` (`in-try-catch`), `no-floating-promises`, `no-misused-promises` (`checksVoidReturn`), `no-promise-executor-return`, and `no-restricted-syntax` for syntax shapes fallow cannot match: `instanceof Promise`, top-level `let`, `process`/`console` patching, and `*Sync` calls outside owner files (fallow callee patterns do not support suffix globs).
- Tests: capped capture, slow-reader backpressure, split-chunk UTF-8, event-loop lag probe, cancel-at-every-await, listener-count and self-exit, repeated-stop (`128 + signal`), and pending-map cleanup.
