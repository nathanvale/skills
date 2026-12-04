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

- Fallow: `rulePacks` (`fallow/policy-violation`) `banned-call` rules banning `Bun.sleepSync`, `Bun.peek`, global `$.nothrow()`/`$.throws()`/`$.env()`/`$.cwd()` mutations, `mock.module` outside preload or isolated test files (`exclude`), `process.getActiveResourcesInfo()`, and `perf_hooks.eventLoopUtilization()`.
- Lint: `@typescript-eslint/no-floating-promises` (catches unawaited `Bun.write`, `proc.stdin.flush()`, `proc.stdin.end()`, and async `.resolves`/`.rejects` matchers), and `no-restricted-syntax` or custom rules for syntax shapes fallow cannot match: `{ raw: ... }` inside `$` templates and `instanceof tty.WriteStream`.
- Config and pinning: pin `devEngines.packageManager` to an exact Bun version and verify `Bun.version` in the repository doctor; set `env = false` in `bunfig.toml` (or pass `--no-env-file`) for CLIs that must ignore cwd `.env` files; pin `#!/usr/bin/env bun` on Bun entry scripts.
- Tests (pinned-Bun probes): 2 MB piped stdout flush against a slow reader, `Bun.spawn` explicit `env` after mutating `process.env`, `Bun.spawn` process-group `detached: true` asserting `pgid === pid` and grandchild termination, `proc.signalCode` vs `proc.exited`, slow-reader `proc.stdin.flush()` backpressure, `Worker` `"ready"` handshake and catastrophic-regex `worker.terminate()` plus `"close"`, self-rearming event-loop lag probe, child-process self-exit handle-leak test, and `bun build --compile` smoke check when shipping single-file executables.
