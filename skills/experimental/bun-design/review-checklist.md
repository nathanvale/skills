# Review checklist

Each line is the review form of one decision under Decide in [SKILL.md](SKILL.md), in the same order. Name every line a finding or clean. Lines marked **Always** are the ones Steer checks on a one-function change, with each line the change touches.

- **Always:** `Bun.spawn` or `Bun.spawnSync` called without an explicit `env` object after runtime `process.env` changes;
- **Always:** `Bun.spawn` with `stdout: "pipe"` left unread or uncapped in memory;
- `Bun.spawn` reading `proc.stderr` without setting `stderr: "pipe"`, or relying on undocumented async `maxBuffer`;
- `await proc.exited` used instead of checking `proc.signalCode` before `proc.exitCode`;
- `Bun.spawnSync` timeout checked via `exitCode` instead of `exitedDueToTimeout`;
- `Bun.spawn({ timeout })` assumed to kill grandchildren or a `SIGTERM`-ignoring child without a process-group ladder or `SIGKILL`;
- `Bun.spawn({ detached: true })` relied on without a pinned-Bun test asserting `pgid === pid`;
- `proc.stdin.write()` in a loop without awaiting `proc.stdin.flush()` and `proc.stdin.end()`;
- `Bun.spawn` `ipc` with default `"advanced"` serialization used with a Node or foreign child;
- **Always:** Bun Shell `$` raced against a timeout or used to capture unbounded output;
- **Always:** interpolated values passed through `sh -c`/`bash -c` inside `$`, or `{ raw: ... }` passed a non-literal;
- **Always:** an untrusted or option-like value interpolated into `$` without `--`, `--flag=value` or validation;
- an interpolated string expected to glob-expand in `$`, or backticks used instead of `$(...)`;
- global `$.nothrow()`, `$.throws(false)`, `$.env(...)` or `$.cwd(...)` mutated in shared or library code;
- a `$` script relying on GNU/BSD flags of a Bun Shell builtin (`rm`, `ls`, `cat`, `mv`, `mkdir`) or assuming `/bin/sh` behaviour for `bun ./script.sh`;
- **Always:** `process.stdout.write(big)` followed by `process.exit()` on a pipe, or an unawaited `Bun.write()` before exit;
- `Bun.write` or `FileSink` trusted for durable, atomic journal writes instead of `node:fs` (`open`, `write`, `fsync`, `rename`);
- a Bun web stream (`Bun.spawn`, `Bun.file().stream()`) passed to `node:stream` `isReadable`/`isWritable`/`isErrored`/`Readable.isDisturbed`, or an async generator stream awaiting without an `AbortSignal`;
- **Always:** a `Worker` script (or its static imports) running a top-level `await` before installing `self.onmessage`, or sending requests before a `"ready"` handshake;
- a `Worker` termination deadline missing a `"close"` settlement handler, reusing a terminated worker, or lacking a pinned-Bun regression test;
- `resourceLimits` relied on for Bun worker memory bounds, complex objects sent on hot `postMessage` paths, or `AsyncLocalStorage` assumed to cross a `Worker` boundary;
- **Always:** `Bun.sleep` passed an `AbortSignal`, `Bun.sleepSync` on a deadline path, an unclamped delay above `2,147,483,647` ms, or `Bun.peek()` in library code;
- `perf_hooks.eventLoopUtilization()`, `monitorEventLoopDelay()`, `process.getActiveResourcesInfo()` or `_getActiveHandles()` used for Bun lag probes or handle-leak tests;
- a Bun child, `Worker`, `FileSink` or `Terminal` left open without release or `unref()`;
- **Always:** a Bun CLI reading `process.env` without disabling automatic cwd `.env` loading (`--no-env-file` or `env = false` in `bunfig.toml`);
- entry-point side effects outside `if (import.meta.main)`, a `#!/usr/bin/env node` shebang run through `bun run` without `--bun`, or `Bun.ModuleGraph` treated as a sandbox;
- **Always:** `bun:test` `useFakeTimers()` assumed to fake `node:timers`, `net`, `http` or `child_process` timers instead of injecting a clock;
- leaked handles (even `.unref()`'d) or disabled timeouts (`0`/`Infinity`) in `bun:test` hiding an unsettled top-level `await`;
- **Always:** `mock.module` called after first import or expected to be undone by `mock.restore()`, or built-in module exports patched in a test;
- **Always:** an unawaited `.resolves`, `.rejects` or async `toThrow()` matcher, or a `done` callback in a `"vitest"` test;
- an unpinned Bun version, `instanceof tty.WriteStream` on piped stdout, error matching on `name` instead of `code`, or unverified `bun build --compile` flags/size across a Bun upgrade.
