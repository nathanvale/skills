---
name: node-design
description: "Write, change or review Node-style TypeScript on Node or Bun: apply the runtime and architecture decisions agents skip by default (streams, backpressure, cancellation, child processes, shutdown, async control flow), prefer a lint or test gate over prose, and teach the ideas to a person who asks."
---

# Node Design

You already know Node and Bun. This skill is the part you skip by default: the runtime decisions you do not make unprompted, the gates that make them stick, and a review checklist. [sources.md](sources.md) lists the sources. For type modelling see `typescript-design`; for test harnesses see `test-design`.

Scan [situations.md](situations.md) before a review, before writing new code or tests, and when a decision below does not settle the case. It maps what you see to the decision and chapter behind it.

## Pick a mode

- **Steer** (default): you were asked to design, write or change Node or Bun
  TypeScript. Apply the decisions below and the checklist, and propose a gate.
  Do not explain the theory or open lessons.
- **Review**: you were asked to review Node or Bun TypeScript. Change nothing.
  Scan [situations.md](situations.md) first, then walk every line of the
  review checklist below and name the clean ones. Trace each finding through
  the code before you report it; label anything you could not trace as a
  guess. Report each finding with its file, line, the decision it breaks (or
  the lint rule) and the smallest fix, then give one verdict: **sound**,
  **fix-first** or **rethink**.
- **Teach**: a person is asking for help understanding, for example "why bound
  this buffer?" or "what does that mean?". Name the decision. Open its lesson
  in their browser (`open <path>` on macOS; the path is in its situations row
  or [lessons/README.md](lessons/README.md)) without reading it yourself, and
  answer their questions. Return to steer mode once they decide.

## Decide

- **One timing per function (no Zalgo).** Pick sync or async and put it in the return type; never return `T | Promise<T>` or answer cache hits synchronously. Treat foreign async values as thenables (`await` or `Promise.resolve`), never `instanceof Promise`. (Bun: holds.)
- **One failure channel and `return await` in `try`.** Never pass `async` to `forEach` or any void callback; never swallow stream or per-task errors into clean EOF. Pick `Promise.all` (fail fast; leaves losers running) vs `Promise.allSettled` on purpose. (Bun: holds.)
- **Bound buffers and respect backpressure.** Cap child output, stdin and unknown-size files with a byte limit and a `truncated` flag, and keep draining past the cap so children do not deadlock. Trim a text cut back to a whole UTF-8 character, and test it with a multibyte character at the cap. Await `write()` callbacks or `drain`. (Bun: adapt; `Bun.spawn` gives web `ReadableStream`, backpressure uses `desiredSize`/`writer.ready`, and spawn pipes drain eagerly.)
- **Compose with `pipeline()`, handle split chunks.** Never chain bare `.pipe()`, which leaks descriptors on error. Decode with streaming `TextDecoder` or joined bytes, hold and flush tails at chunk boundaries, and honour fork (slowest branch) and merge (`end: false`) rules. (Bun: adapt; prefer `pipeTo`/`pipeThrough` for web streams; `tee()` buffers the fast branch.)
- **Close check-then-act races and share one concurrency limit.** Set guards before the first `await` or share the in-flight promise (single flight). Cache the promise, evict rejections at once, cap size, and release "seen" keys on completion. Put fan-out limits in one shared queue with a drained signal and stated failure policy. (Bun: holds; `UV_THREADPOOL_SIZE` is n/a.)
- **Cancellation is cooperative.** `Promise.race([work, timeout])` abandons work instead of stopping it. The exception is a race that follows an abort the caller already made: that race is the bounded grace wait. Read the caller for that abort before you flag a race. Pass an `AbortSignal`, check at await boundaries, clear timers in `finally`, and share one bounded-wait helper. Hold it with a `no-restricted-syntax` ban on `Promise.race` outside the helper and a cancel-at-every-await test. (Bun: adapt; `node:timers/promises` takes `{ signal }`; timers clamp at 2,147,483,647 ms on both.)

  ```ts
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limitMs);
  try { return await runWork(controller.signal); } finally { clearTimeout(timer); }
  ```

- **Keep the event loop free on deadline or user-driven paths.** Sync I/O, unbounded regexes and whole-file parses freeze timers and signals. Slice rare loops with `setImmediate` (never `process.nextTick`, which starves I/O) or offload to a `Worker` or detached child with an external timer; skip pools for one-shot work. (Bun: adapt; use `Bun.spawn` with `timeout` or web `Worker`.)
- **Pair every handle and listener with its release.** Unregister `on`, `addEventListener` and timers in `finally`, `unref` non-essential handles, set an explicit `error` listener policy per emitter, clean up in async iterator `return()`, and test that finished commands exit alone. (Bun: holds; test self-exit on the pinned Bun version.)
- **Shut down gracefully and fail fast on crashes.** Prefer `process.exitCode` over `process.exit` after writes. Stop child groups in two stages (`SIGTERM`, bounded grace, `SIGKILL`), classify exits (requested, code, signal), let a second signal exit with `128 + signal`, and do bounded cleanup then exit non-zero on uncaught errors. (Bun: adapt; a throw inside `uncaughtException` is fatal; `cluster` is n/a for CLIs.)
- **Stateless modules, runtime privacy and owned seams.** No import-time side effects or top-level mutable state; inject hosts from one wiring point, export factories over classes, hide state in closures or `#private`, split user capabilities from owner controls, and wrap at one seam instead of patching `process` or imports. (Bun: adapt; guard scripts with `import.meta.main`; avoid non-portable `__dirname`/`import.meta.dir`.)
- **Bound pre-init queues and protocol shared channels.** Model readiness as explicit states; bound pre-init queues and reject waiters if init fails. On duplex channels use correlation IDs, timeouts, reject-all-on-close, and closed-set message kinds (command, event, document). Prefer an append-only log when readers need replay. (Bun: adapt; `Bun.spawn` `ipc` is Bun-to-Bun; stdio works for any.)

## Prefer a gate

Propose adding a gate instead of repeating a rule in review:

- Lint: `@typescript-eslint/return-await` (`in-try-catch`), `no-floating-promises`, `no-misused-promises` (`checksVoidReturn`), `no-promise-executor-return`, cycle checks (`circular-dependencies`), and `no-restricted-syntax` for `.pipe(`, `instanceof Promise`, `Promise.race` outside the shared bounded-wait helper, top-level `let`, `export default`, `process`/`console` patching, `Sync` calls outside owner files, and `process.exit` outside one host file.
- Compiler: `verbatimModuleSyntax`, `noUncheckedSideEffectImports`, and `allowImportingTsExtensions` (for `.ts` imports on Bun).
- Tests: capped capture, slow-reader backpressure, split-chunk UTF-8, event-loop lag probe, cancel-at-every-await, listener-count and self-exit, repeated-stop (`128 + signal`), and pending-map cleanup.

## Review checklist

Each line is the review form of one decision above, in the same order. Check the code against every line:

- mixed sync/async return (`T | Promise<T>`), sync cache hit, or `instanceof Promise` check;
- `return promise` inside `try`, `async` passed to `forEach` or a void callback, `void` on a promise with no stated rejection policy, or swallowed stream or per-task error;
- uncapped buffer (`proc.text()`, `readFile`, unbounded array), a cap that stops draining, a text cut that splits a UTF-8 character, or ignored `write()`;
- bare `.pipe()`, per-chunk `toString()`, missing flush on a tail buffer, or a merge without `end: false`;
- check-then-act across `await`, unbounded `Promise.all`, per-call limits that multiply, cached rejections, or an uncapped cache;
- `Promise.race` timeout that neither aborts the work (read the caller) nor clears its timer, or a second timer helper with no signal;
- sync I/O, heavy parse or `process.nextTick` loop on a deadline path;
- listener, timer, iterator or child handle missing `finally` release, or an emitter with no `error` policy;
- `process.exit` cutting off writes, unbounded stop wait, unclassified respawn, or an `uncaughtException` handler that keeps running;
- module-level `let`, import side effect, patched global, leaked lifecycle control, TypeScript `private` where `#private` or a closure belongs, or a host (clock, `process`) read directly instead of injected;
- unbounded pre-init queue, waiters left pending when init fails, or shared channel missing correlation ID, timeout or close cleanup.

## Owned copies

Books in [sources.md](sources.md) are cited, never copied. Read the person's
book library once per session, before your first citation:
`cat "${NATHANVALE_SKILLS_DATA_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/nathanvale-skills}/book-library.json"`
(`{"offer": "ask" | "never", "books": [{"title": "...", "path": "..."}]}`).
No file means nothing owned and `offer` is `ask`.

- **Cite from memory by chapter, item or section.** Read an owned copy only
  when you are unsure, when the claim rests on a specific detail or an uncommon
  edge case, when the person pushes back, or in teach mode. Then cite its PDF
  page index; where the copy disagrees with this skill, the copy wins and you
  say so.
- **Teach, owned:** show the person the copy where the cited section starts,
  and say you showed it. PDF: find the page index with `pdftotext` (pages
  split on form feeds), then `osascript -e 'tell application "Google Chrome" to open location "file://<path>#page=<n>"'`.
  EPUB: `open -a Books "<path>"`, then name the chapter and section heading.
- **Not owned, `offer` is `ask`:** end your first reply that cites a book with
  one line: "Own this book as a PDF or EPUB? Give me its path and I'll use it
  from now on (or say never)." Save the answer to the book library, creating
  it (folder 0700, file 0600) if missing; "never" sets `offer` to `never`.
- Never write book text into a repository, commit, pull request or lesson;
  quote at most one sentence to the person. Never search for a copy.

## Vocabulary

- **Zalgo:** a function that finishes synchronously on some calls and asynchronously on others.
- **Backpressure:** the signal from a slow consumer asking a writer to pause until it drains.
- **Single flight:** sharing one in-flight promise across identical concurrent callers.
- **Cooperative cancellation:** passing a signal the work checks at await boundaries to stop cleanly.
- **Keep-alive handle:** an active timer, listener, stream or child keeping the event loop alive.
- **Capability split:** handing callers only the safe operation while the owner keeps settle and kill.

## Done

- Every buffer, fan-out, queue and shutdown wait has an explicit bound and failure path.
- Every listener, timer, stream, iterator and child is released on both normal and error exits.
- No sync I/O or unbounded CPU work sits on a deadline or signal path.
- Any rule enforced by hand that a lint rule or test can enforce is proposed as a gate.
