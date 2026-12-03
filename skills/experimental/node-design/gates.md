# Gates

A gate holds a decision better than review does. Propose each one below that the repository lacks.

- Lint: `@typescript-eslint/return-await` (`in-try-catch`), `no-floating-promises`, `no-misused-promises` (`checksVoidReturn`), `no-promise-executor-return`, cycle checks (`circular-dependencies`), and `no-restricted-syntax` for `.pipe(`, `instanceof Promise`, `Promise.race` outside the shared bounded-wait helper, top-level `let`, `export default`, `process`/`console` patching, `Sync` calls outside owner files, and `process.exit` outside one host file.
- Compiler: `verbatimModuleSyntax`, `noUncheckedSideEffectImports`, and `allowImportingTsExtensions` (for `.ts` imports on Bun with `noEmit` or `emitDeclarationOnly`; use `rewriteRelativeImportExtensions` when `tsc` emits JavaScript).
- Tests: capped capture, slow-reader backpressure, split-chunk UTF-8, event-loop lag probe, cancel-at-every-await, listener-count and self-exit, repeated-stop (`128 + signal`), and pending-map cleanup.
