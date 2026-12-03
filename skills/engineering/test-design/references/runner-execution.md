# Runner Execution

Read this profile only when runner execution semantics can change the confidence claim. Skip it for a simple isolated unit test whose discovery, mode, lifecycle, and result accounting are already fixed by an owning repository command.

- Record execution mode and termination: one-shot run, watch loop, persistent service, or outer command deadline.
- Record runtime and version, cwd, config, loaders, preloads, transform path, module mode, and source-map path. Compare the test transform and loader path with the production build or runtime path before claiming parity.
- Treat file isolation, file concurrency, within-file isolation, and within-file test concurrency as separate axes. Name exclusive ports, temporary roots, databases, and shared globals, environment, timers, servers, module caches, and mock state.
- Verify the selector, expected file count, and expected test count. Treat zero tests, skipped work, todo work, missing shards, and duplicate shards as explicit outcomes.
- Record the randomized-order seed and replay it before widening. Order changes diagnose shared state; repetition alone does not create confidence.
- Separate timeout, cancellation, and cleanup: per-test timeout, outer deadline, graceful cancellation, forced termination, and resource release are different claims. Runner-managed child termination is hygiene, not proof of application-owned cleanup. Prove cleanup through an independent observable.
- Await promises and subtests. Use assertion plans only when callback count or data cardinality is part of the proof; avoid universal assertion-count rules.
- Name the real boundary hidden by each test double, the practicality gained, confidence lost, restoration owner, and public canary that restores confidence.
- Use compact human output for the focused loop. For qualification, retain a protocol-complete machine receipt plus reporter output and exit status as complementary evidence; never parse application stdout as runner protocol. Treat human reporter text as presentation unless the repository owns it as a public contract.
- Record project identity and shard identity. Merge receipts mechanically, then reject missing, duplicate, or incompatible project and shard results.
- Keep type checking, test execution, coverage, affected-only selection, stress, and performance as separate claims. Coverage proves reachability; affected-only selection accelerates feedback but does not replace the broad final gate.
- Preserve or raise repository-owned coverage floors and explain exclusions. Execution GREEN does not prove type correctness.

## Performance, parallelism, concurrency, isolation, and sharding

- **Profile before tuning workers, isolation, parallelism, or shards.** Capture
  Central Processing Unit (CPU) and heap profiles or per-file timings first, and
  attribute wall time to discovery, transform, setup, import, test execution,
  teardown, and reporting before changing runner flags.
- **Keep parallelism and concurrency distinct.** Parallelism runs multiple test
  files simultaneously across separate workers or processes; concurrency runs
  multiple tests simultaneously inside the same worker or file. Concurrency
  helps input/output-bound tests but immediately exposes shared mutable state
  (globals, environment variables, temp paths, and module caches).
- **Weigh isolation cost against state-leak risk.** Full per-file isolation
  (a fresh module graph and global environment per file) prevents cross-file
  pollution at the cost of repeated module loading and transforms. Relax
  isolation only after proving every test cleans up its own state and measuring
  the real speedup.
- **Shard Continuous Integration (CI) runs by measured timings, not file name.**
  Alphabetical sharding puts several slow suites on one shard. Feed recorded
  per-file timings into the shard splitter, refresh timing entries when slow
  suites move or disappear, and reject empty or duplicate shards.
- **Bun versus Vitest:** Vitest runs files in parallel across configurable
  worker pools (`forks`, `threads`, or `vmThreads`) with `isolate: true` by
  default, supports `test.concurrent`, `--shard=i/n`, and Node CPU/heap
  profiling flags (`--cpu-prof`, `--heap-prof`). `bun test` compiles TypeScript
  natively, supports `--concurrent` for within-file concurrency, `--shard=i/n`,
  `--timings`, and `--update-timings`, and suppresses passing lines when
  `AGENT=1` or `CLAUDECODE=1` is set. Avoid relying on Bun's `--changed` flag
  alone when tests read fixtures, docs, or scripts by path, because `--changed`
  tracks static module imports only and can silently run zero tests.
