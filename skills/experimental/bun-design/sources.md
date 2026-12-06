# Sources

Checked 2026-12-03. These sources back the decisions in [situations.md](situations.md).
Cite the Bun documentation URL and heading (or the labelled Bun 1.4.4 run) in a finding instead of restating the page. This skill cites no book; if a review also cites a book from a sibling skill (`node-design`, `typescript-design`, `test-design`), follow [owned-copies.md](owned-copies.md).

## Bun official documentation

- [Spawn (`Bun.spawn`)](https://bun.com/docs/runtime/child-process): "Spawn a process (`Bun.spawn()`)", "Input stream", "Output streams", "Exit handling", "Using AbortSignal", "Using timeout and killSignal", "Using maxBuffer", "Inter-process communication (IPC)", "IPC between Bun & Node.js", "Blocking API (`Bun.spawnSync()`)", "Benchmarks", "Reference".
- [Bun Shell (`$`)](https://bun.com/docs/runtime/shell): "Getting started", "Features" (Globs), "Error handling", "Reading output", "Environment variables", "Changing the environment variables", "Changing the working directory", "Command substitution (`$(...)`)", "Builtin Commands", "`$.escape` (escape strings)", "Security in the Bun shell", "Argument injection", "`.sh` file loader", "Implementation notes".
- [File I/O](https://bun.com/docs/runtime/file-io): "Writing files (`Bun.write()`)", "Incremental writing with `FileSink`", "Reference".
- [Streams](https://bun.com/docs/runtime/streams): "Handling backpressure", "Direct `ReadableStream`", "Async generator streams".
- [Workers](https://bun.com/docs/runtime/workers): "`\"open\"`", "Messages with `postMessage`", "Performance optimizations", "Terminating a worker", "`\"close\"`", "Managing lifetime", "Memory usage with `smol`", "`process.exit()`", "`Bun.isMainThread`".
- [Module resolution](https://bun.com/docs/runtime/module-resolution): "`import.meta`".
- [ModuleGraph](https://bun.com/docs/runtime/module-graph): `Bun.ModuleGraph` per-graph isolation and disposal caveats.
- [Environment variables](https://bun.com/docs/runtime/environment-variables): "Disabling automatic `.env` loading".
- [bunfig](https://bun.com/docs/runtime/bunfig): `env`, `smol`, and test configuration keys.
- [Utils](https://bun.com/docs/runtime/utils): "`Bun.version`", "`Bun.main`", "`Bun.sleep()`", "`Bun.sleepSync()`", "`Bun.peek()`".
- [Glob](https://bun.com/docs/runtime/glob): `Bun.Glob`.
- [Node.js compatibility](https://bun.com/docs/runtime/nodejs-compat): `node:child_process`, `node:cluster`, `node:worker_threads`, `node:timers`, `node:async_hooks`, `node:perf_hooks`, `node:stream`, `node:fs`, `process`, `setTimeout`.
- [Watch mode](https://bun.com/docs/runtime/watch-mode) and [Runtime CLI reference](https://bun.com/docs/runtime): "`--bun`", "`--watch-kill-signal`", CLI flags.
- [Bundler](https://bun.com/docs/bundler): `bun build` overview (note: `/bundler/executables` returned not found on 2026-12-03, so verify `--compile` flags directly with `bun build --help` on the pinned binary).
- [Test runtime behavior](https://bun.com/docs/test/runtime-behavior): "Test Timeouts", "Timers", "Unsettled Top-Level Await".
- [Dates and times (test)](https://bun.com/docs/test/dates-times): "Fake timers".
- [Mocks (test)](https://bun.com/docs/test/mocks): "Module Mocks Are Removed After Each Test File", "Import Timing Effects", "Cleanup After Each Test File".
- [Parallel and isolated test runs](https://bun.com/docs/test/parallel): "`--isolate`", "`--isolate=modules`".

## Labelled Bun 1.4.4 runs

Empirical probes executed on Bun 1.4.4 (macOS / Darwin, checked 2026-12-03) where the official documentation is silent or behaviour needed direct confirmation. Treat each as evidence for Bun 1.4.4, not a documentation guarantee, and keep a pinned-Bun probe for every item your code depends on:

- **Spawn and process groups:** `timeout` killing one pid only (grandchildren survive; `SIGTERM`-ignoring child keeps running); `detached: true` forming a process group (`pgid === pid`) reachable by `process.kill(-pid, sig)`; `exited` resolving `128 + signal` while `exitCode` is `null` and `onExit` runs after `exited`; unread `stdout: "pipe"` draining 2 MB into memory without deadlocking the child; async `maxBuffer` undocumented kill behaviour; `spawnSync` `exitedDueToTimeout`; `proc.stdin.write()` returning number or promise and `flush()` blocking behind a sleeping reader; default child `env` inheriting the startup snapshot rather than live `process.env`.
- **Bun Shell (`$`):** argv escaping vs nested `sh -c` injection; option-like `--help` argument passthrough; non-glob-expanded interpolated strings vs array argument expansion; `exitCode` 143 on `SIGTERM`, exit 1 on missing command, last-command pipeline exit code (no pipefail), missing `cwd` error with no `exitCode`; absence of `kill`/`signal`/`timeout` on `$` (50 MB buffered; running `sleep 5` cannot be stopped); live `process.env` inheritance.
- **Pipe flushing and errors:** `process.stdout.write(2 MB); process.exit(0)` truncating piped output (131,072 bytes; 65,536 bytes behind a slow reader) vs full delivery via `process.exitCode`, `await Bun.write(Bun.stdout, ...)`, write callback, or `console.log`; throwing inside `uncaughtException` exiting with code 7; piped `process.stdout` having no `hasColors` method until `tty.WriteStream.prototype` is read, then answering `true` on 1.4.4 and 1.4.5 alike (unguarded `hasColors()` on a pipe throws before that read and answers `true` after it; `isTTY` is unset on a pipe, so checking it first stops both the throw and the misleading `true`), and `hasColors()` answering `false` on a TTY under `NO_COLOR` or `TERM=dumb` (pipe checked 2026-12-06 on 1.4.4 and 1.4.5; TTY checked 2026-12-04, rechecked on Linux 2026-12-06).
- **Workers, timers and modules:** early message dropped behind top-level `await` before `self.onmessage`; catastrophic regex terminated by `worker.terminate()` with `"close"` event; `worker.unref()` self-exit; `Bun.sleep` ignoring `{ signal }` vs `node:timers/promises` rejecting with `AbortError`; `setTimeout` overflowing above `2,147,483,647` ms to about 1 ms with `TimeoutOverflowWarning`; `import.meta.main` and `Bun.isMainThread`; `?query` forcing module re-evaluation; `.env` autoload and `--no-env-file` / `env = false` opt-outs.

## Bun upgrade tracker

- [Bun 1.5 breaking changes (#49571)](https://github.com/oven-sh/bun/issues/49571): merged list as of 2026-12-02 plus "Under consideration" items. Use as a refresh trigger on every Bun minor bump, not as permanent authority.

## Refresh

Re-run the Bun 1.4.4 empirical checks (pipe flush, spawn `env`, spawn `timeout`/`killSignal`, `detached` process group, `signalCode`/`exited`, eager pipe drain, `stdin.flush()`, worker early message and `terminate()`, `Bun.sleep` signal, timer overflow, `.env` autoload, and `$` cancel/cap) on the pinned Bun at every minor bump, and re-read the active Bun breaking-changes tracker. Remove any claim you cannot confirm, then update the checked date.
