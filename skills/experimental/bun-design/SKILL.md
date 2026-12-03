---
name: bun-design
description: "Write, change or review Bun-native TypeScript: Bun.spawn, Bun Shell ($), Bun.file and Bun.write, Web Workers, bun:test, bunfig.toml, bun build and Bun upgrades; prefer a lint or test gate over prose, and teach when asked."
---

# Bun Design

- **Situations:** scan [situations.md](situations.md) before a review, new code or tests, or when Decide leaves doubt.
- **Citing** a Bun doc, Bun 1.4.4 run, or sibling book: cite URL and heading (or run) from [sources.md](sources.md); for books follow [owned-copies.md](owned-copies.md).
- **Terms:** open [vocabulary.md](vocabulary.md) for Bun runtime terms or in Teach mode.
- **Gates:** after every finding, change or teach answer, name the [gates.md](gates.md) gate.

## Steer (default)

You were asked to design, write or change Bun-native TypeScript.

1. **Apply** Decide below; for runtime-agnostic stream, concurrency or shutdown rules, call the Skill tool with `node-design`.
2. **Update** every reader and test: search old names; list unseen ones. For test edits, call the Skill tool with `test-design`.
3. **Check** against [review-checklist.md](review-checklist.md) (for a one-function change, its **Always** lines and touched lines).

<!-- BEGIN:skills-blocks-steer-mode-done -->

Steer is done when your final reply gives the result of every line of Done and names the gate you added or proposed.

<!-- END:skills-blocks-steer-mode-done -->

## Review

You were asked to review Bun-native TypeScript.

<!-- BEGIN:skills-blocks-review-mode -->

Change nothing. Open [review-checklist.md](review-checklist.md) and walk every line of it, one at a time.

Trace each finding through the code before you report it. A defect visible in the code itself, such as a timer not cleared in `finally`, is traced; label as a guess only a claim that needs runtime behaviour you could not check.

Report each finding with its file, line, traced or guess, the checklist line it hits, the smallest fix and any gate that would hold it. Then give one verdict: **sound**, **fix-first** or **rethink**.

Review is done when your reply names every line of review-checklist.md as a finding or as clean.

<!-- END:skills-blocks-review-mode -->

## Teach

A person asks for help understanding a Bun decision or term.

1. **Name** the decision and its situations row.
2. **Show** its lesson: open the row's Lesson path in their browser (`open <path>` on macOS) without reading it; a row with no lesson has none.
3. **Cite** the Bun doc URL and heading, noting when a fact is a Bun 1.4.4 run.
4. **Answer** using [vocabulary.md](vocabulary.md). Teach ends when they decide; return to Steer.

## Decide

- **Spawn explicitly.** Pass `env: { ...process.env, ...overrides }` on `Bun.spawn`/`Bun.spawnSync` (1.4.4 inherits startup env). Cap `proc.stdout` in your reader and `kill()` past it (unread pipes buffer in memory); set `stderr` explicitly; skip undocumented async `maxBuffer`. Branch on `signalCode` before `exitCode` (never `exited`), check `spawnSync` `exitedDueToTimeout`, and run your own `SIGTERM`/grace/`SIGKILL` group ladder (`detached: true` on `Bun.spawn` is undocumented: test `pgid === pid` or use `node:child_process`). Pace `proc.stdin` with `await flush()` and `await end()`. Use `ipc` Bun-to-Bun (`serialization: "json"` for Node).
- **Contain Bun Shell (`$`).** Keep `$` for short trusted scripts: no `kill`, `signal`, `timeout`, `detached` or output cap. Avoid `sh -c`, ban non-literal `{ raw }`, guard `-`-prefixed args with `--` or `--flag=value`, expand globs via `Bun.Glob` or arrays, and use `$(...)`. Chain `.nothrow()`, `.env()` and `.cwd()` per command (never mutate `$` globally), note `.text()` implies `.quiet()`, and spawn system binaries when builtin flags differ.
- **Flush pipes; own durability.** Never follow `process.stdout.write(big)` with `process.exit()` on a pipe (truncates on 1.4.4): set `process.exitCode`, `await Bun.write(Bun.stdout, data)`, or exit in the callback. Await `Bun.write` before exit; handle `EPIPE`. Use `node:fs` (`open`, `write`, `fsync`, `rename`) for durable atomic journals. Compose Bun web streams with `pipeTo`/`pipeThrough`, keep them off `node:stream` `isErrored`/`isReadable`, and pass `AbortSignal` into generator awaits.
- **Guard Workers.** Install `self.onmessage` before any top-level `await` (including imports) and wait for `"ready"` over Bun-only `"open"`. For CPU deadlines, arm a main-thread timer, call `worker.terminate()`, settle on `"close"`, never reuse terminated workers, and keep a pinned-Bun test (termination is experimental). Bound memory by input size and timer (`resourceLimits` is ignored; `smol: true` only), send small primitives/strings for fast `postMessage`, and pass `AsyncLocalStorage` context in messages.
- **Verify timers and probes.** Use `node:timers/promises` `setTimeout(ms, undefined, { signal })`, never `Bun.sleep` (ignores `AbortSignal` on 1.4.4) or `Bun.sleepSync`; clamp delays above `2,147,483,647` ms and ban `Bun.peek()` in libraries. Probe lag with self-rearming `setTimeout` + `performance.now()` (`eventLoopUtilization()` returns zeros; `monitorEventLoopDelay()` shifts in 1.5), and test handle leaks via child self-exit (`getActiveResourcesInfo()` returns `[]`). Release or `unref()` children, workers, `FileSink` and `Terminal`.
- **Isolate env and entry.** Disable cwd `.env` autoload in CLIs (`--no-env-file` or `bunfig.toml` `env = false`). Guard entries with `import.meta.main` and workers with `Bun.isMainThread`, pin `#!/usr/bin/env bun` (or `--bun`), set `--watch-kill-signal`, and never treat `Bun.ModuleGraph` as a sandbox.
- **Isolate `bun:test`.** Inject clocks: `useFakeTimers()` fakes `globalThis` timers only (`node:timers`, `net`, `http`, `child_process` stay real). Keep finite timeouts and release handles in `afterEach` (unref'd handles still mask hung top-level awaits). Inject seams over `mock.module` (not hoisted; survives `mock.restore()`) and never patch built-ins (`--isolate` keeps patches). Always `await` `.resolves`/`.rejects`/async `toThrow()`, and drop `done` callbacks in `"vitest"`.
- **Pin Bun and upgrades.** Pin `Bun.version` (`devEngines.packageManager`, doctor) and re-run Bun 1.4.4 probes on every minor bump. Match errors by `code` (never `name`), test `isTTY` (never `instanceof tty.WriteStream`), and verify `bun build --compile` flags and size on pinned Bun.

## Done

- Every Bun-native process, shell, file, worker, timer and `bun:test` boundary obeys Decide.
- Every undocumented Bun behaviour relied upon has a pinned-Bun regression test.
