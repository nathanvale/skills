---
name: node-design
description: "Write, change or review Node-style TypeScript on Node or Bun: apply the runtime and architecture decisions agents skip by default (streams, backpressure, cancellation, child processes, shutdown, async control flow), prefer a lint or test gate over prose, and teach the ideas to a person who asks."
---

# Node Design

- **Situations:** scan [situations.md](situations.md) before a review, before writing new code or tests, and when a decision below does not settle the case: it maps what you see in the code to what to reach for.
- **Citing:** before you cite a book, chapter, item or section, in any mode, read [owned-copies.md](owned-copies.md) and follow it.
- **Terms:** read [vocabulary.md](vocabulary.md) when a term is unclear.
- **Gates:** propose each gate in [gates.md](gates.md) that the repository lacks.

## Steer (default)

You were asked to design, write or change Node or Bun TypeScript.

1. **Apply** every decision under Decide to the code, with the Bun note of each situations row you use.
2. **Check** your change against every line of [review-checklist.md](review-checklist.md).

<!-- BEGIN:skills-blocks-steer-mode-done -->

Steer is done when you have checked every line of the Done list and named the gate you added or proposed one.

<!-- END:skills-blocks-steer-mode-done -->

## Review

You were asked to review Node or Bun TypeScript.

<!-- BEGIN:skills-blocks-review-mode -->

Change nothing. Open [review-checklist.md](review-checklist.md) and walk every line of it, one at a time.

Trace each finding through the code before you report it. A defect visible in the code itself, such as a timer not cleared in `finally`, is traced; label as a guess only a claim that needs runtime behaviour you could not check.

Report each finding with its file, line, traced or guess, the checklist line it hits, the smallest fix and any gate that would hold it. Then give one verdict: **sound**, **fix-first** or **rethink**.

Review is done when your reply names every line of review-checklist.md as a finding or as clean.

<!-- END:skills-blocks-review-mode -->

## Teach

A person asks for help understanding, for example "why bound this buffer?" or "what does that mean?".

1. **Name** the decision and its situations row.
2. **Show** its lesson: open it in their browser (`open <path>` on macOS; the path is in the row or [lessons/README.md](lessons/README.md)) without reading it yourself, or say it has none.
3. **Cite** the row's source after following [owned-copies.md](owned-copies.md).
4. **Answer** their questions, taking any term from [vocabulary.md](vocabulary.md). Teach is done when they decide; then return to Steer.

## Decide

- **Timing: one timing per function (Zalgo).** Put sync or async in the return type, the same on every path, cache hits included. Treat foreign async values as thenables (`await` or `Promise.resolve`).
- **Timing: one failure channel.** Use `return await` inside `try`. Await async callbacks (`for...of`, `Promise.all`); `forEach` and void callbacks drop rejections. Give every `void` promise a stated rejection policy. Surface stream and per-task errors as failures, distinct from clean EOF. Choose `Promise.all` or `Promise.allSettled` on purpose.
- **Bound buffers; respect backpressure.** Cap child output, stdin and unknown-size files with a byte limit and a `truncated` flag, and keep draining past the cap so children do not deadlock. Trim a text cut back to a whole UTF-8 character, and test it with a multibyte character at the cap. Await `write()` callbacks or `drain`.
- **Bound streams with `pipeline()`,** which destroys every stage on error. Decode with a streaming `TextDecoder` or joined bytes, flush held tails at end of input, and pass `end: false` when merging.
- **Bound concurrency.** Set guards before the first `await`, or share the in-flight promise (single flight). Cache the promise, evict rejections at once, cap size, and release "seen" keys on completion. Put fan-out under one shared queue with a stated failure policy.
- **Bound readiness and channels.** Model readiness as explicit states; bound pre-init queues and reject waiters if init fails. Give duplex channels correlation IDs, timeouts and reject-all-on-close.
- **Cancel cooperatively.** `Promise.race([work, timeout])` abandons work instead of stopping it. The exception is a race with an abort on its timeout path, in either order: the caller aborts and then races a bounded grace wait, or the race's timeout aborts a signal the work was given. Read the caller for that abort before you flag a race. Pass an `AbortSignal`, check it at await boundaries, and give it to one shared bounded-wait helper and to every sleep or timer helper.
- **Cancel needs a free event loop.** Keep sync I/O, unbounded regexes and whole-file parses off deadline or user-driven paths: slice rare loops with `setImmediate`, or offload to a `Worker` or a detached child with an external timer.
- **Release every keep-alive handle** in `finally`: listeners, timers and async iterators (`return()`). `unref` non-essential handles, set an `error` policy per emitter, and test that finished commands exit alone.
- **Release on shutdown; fail fast on crashes.** Set `process.exitCode` after writes in place of `process.exit`. Stop child groups in two stages (`SIGTERM`, bounded grace, `SIGKILL`), classify exits before a respawn, and on uncaught errors do bounded cleanup then exit non-zero.
- **Own state and seams.** Importing a module only defines things. Inject hosts (clock, `process`) from one wiring point, hide state in closures or `#private`, keep settle and kill with the owner, and wrap at one seam in place of patching `process` or imports.

## Done

- Every buffer, fan-out, queue and shutdown wait has an explicit bound and failure path.
- Every listener, timer, stream, iterator and child is released on both normal and error exits.
