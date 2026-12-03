---
name: node-design
description: "Write, change or review Node-style TypeScript on Node or Bun: apply the runtime and architecture decisions agents skip by default (streams, backpressure, cancellation, child processes, shutdown, async control flow), prefer a lint or test gate over prose, and teach the ideas to a person who asks."
---

# Node Design

- **Situations:** scan [situations.md](situations.md) before a review, new code or tests, and when a decision below does not settle the case.
- **Citing a book, chapter, item or section** (any mode): first follow [owned-copies.md](owned-copies.md).
- **Gates:** after every finding, change or teach answer, name the [gates.md](gates.md) gate that would hold it.

## Steer (default)

You were asked to design, write or change Node or Bun TypeScript.

1. **Apply** every decision under Decide to the code, with the Bun note of each situations row you use.
2. **Update** every reader of what you changed, tests included: search for the old names; list any you cannot see. Test edits follow test-design.
3. **Check** your change against every line of [review-checklist.md](review-checklist.md); for a one-function change, its **Always** lines and each line the change touches.

<!-- BEGIN:skills-blocks-steer-mode-done -->

Steer is done when your final reply gives the result of every line of Done and names the gate you added or proposed.

<!-- END:skills-blocks-steer-mode-done -->

<!-- BEGIN:skills-blocks-report-step@steer -->

**Report.** Run `bun <skill-dir>/dist/cli.mjs report add` with this use's facts, where `<skill-dir>` is the folder holding this `SKILL.md`:

- `--mode`: steer, review or teach, the mode you are ending.
- `--task-kind`: one of the kinds `report add --help` lists.
- `--rule` for each rule you applied and `--file` for each skill file you opened, repeated; a rule id is the code span that opens each Decide line, review checklist line and situations row.
- `--outcome clean`, or `--outcome gap` with `--gap` and `--gap-rule`: `missing-rule` (no rule covered the case; give the nearest rule), `wrong-rule` (a rule led you wrong), `unclear` (you could not apply a rule as written) or `not-reached` (a rule applied but you reached it too late or not at all).
- `--pushback disagreed` when the person or a reviewer disagreed with this skill's advice; otherwise `--pushback none`.
- `--note`: at most one plain sentence; no code, secrets or paths.

Done when it confirms or refuses. On a refusal, fix the named field once if the repair line says how; otherwise state the refusal in one line and finish. Records are written only by this command.

<!-- END:skills-blocks-report-step@steer -->

## Review

You were asked to review Node or Bun TypeScript.

<!-- BEGIN:skills-blocks-review-mode -->

Change nothing. Open [review-checklist.md](review-checklist.md) and walk every line of it, one at a time.

Trace each finding through the code before you report it. A defect visible in the code itself, such as a timer not cleared in `finally`, is traced; label as a guess only a claim that needs runtime behaviour you could not check.

Report each finding with its file, line, traced or guess, the checklist line it hits, the smallest fix and any gate that would hold it. Then give one verdict: **sound**, **fix-first** or **rethink**.

Review is done when your reply names every line of review-checklist.md as a finding or as clean.

<!-- END:skills-blocks-review-mode -->

<!-- BEGIN:skills-blocks-report-step@review -->

**Report.** Run `bun <skill-dir>/dist/cli.mjs report add` with this use's facts, where `<skill-dir>` is the folder holding this `SKILL.md`:

- `--mode`: steer, review or teach, the mode you are ending.
- `--task-kind`: one of the kinds `report add --help` lists.
- `--rule` for each rule you applied and `--file` for each skill file you opened, repeated; a rule id is the code span that opens each Decide line, review checklist line and situations row.
- `--outcome clean`, or `--outcome gap` with `--gap` and `--gap-rule`: `missing-rule` (no rule covered the case; give the nearest rule), `wrong-rule` (a rule led you wrong), `unclear` (you could not apply a rule as written) or `not-reached` (a rule applied but you reached it too late or not at all).
- `--pushback disagreed` when the person or a reviewer disagreed with this skill's advice; otherwise `--pushback none`.
- `--note`: at most one plain sentence; no code, secrets or paths.

Done when it confirms or refuses. On a refusal, fix the named field once if the repair line says how; otherwise state the refusal in one line and finish. Records are written only by this command.

<!-- END:skills-blocks-report-step@review -->

## Teach

A person asks for help understanding a decision or a term.

1. **Name** the decision and its situations row.
2. **Show** its lesson: open the row's Lesson path in their browser (`open <path>` on macOS) without reading it yourself; a row with no lesson has none.
3. **Cite** the row's source.
4. **Answer** their questions, taking any term from [vocabulary.md](vocabulary.md). Teach is done when they decide; then return to Steer.

<!-- BEGIN:skills-blocks-report-step@teach -->

**Report.** Run `bun <skill-dir>/dist/cli.mjs report add` with this use's facts, where `<skill-dir>` is the folder holding this `SKILL.md`:

- `--mode`: steer, review or teach, the mode you are ending.
- `--task-kind`: one of the kinds `report add --help` lists.
- `--rule` for each rule you applied and `--file` for each skill file you opened, repeated; a rule id is the code span that opens each Decide line, review checklist line and situations row.
- `--outcome clean`, or `--outcome gap` with `--gap` and `--gap-rule`: `missing-rule` (no rule covered the case; give the nearest rule), `wrong-rule` (a rule led you wrong), `unclear` (you could not apply a rule as written) or `not-reached` (a rule applied but you reached it too late or not at all).
- `--pushback disagreed` when the person or a reviewer disagreed with this skill's advice; otherwise `--pushback none`.
- `--note`: at most one plain sentence; no code, secrets or paths.

Done when it confirms or refuses. On a refusal, fix the named field once if the repair line says how; otherwise state the refusal in one line and finish. Records are written only by this command.

<!-- END:skills-blocks-report-step@teach -->

## Decide

- `decide.one-timing` **Timing: one timing per function (Zalgo).** Put sync or async in the return type, the same on every path, cache hits included. Treat foreign async values as thenables (`await` or `Promise.resolve`).
- `decide.one-failure-channel` **Timing: one failure channel.** Use `return await` inside `try`. Await async callbacks (`for...of`, `Promise.all`); `forEach` and void callbacks drop rejections. Give every `void` promise a stated rejection policy. Surface stream and per-task errors as failures, distinct from clean EOF. Choose `Promise.all` or `Promise.allSettled` on purpose.
- `decide.bound-buffers` **Bound buffers; respect backpressure.** Cap child output, stdin and unknown-size files with a byte limit and a `truncated` flag, and keep draining past the cap so children do not deadlock. Trim a text cut back to a whole UTF-8 character, and test it with a multibyte character at the cap. Await `write()` callbacks or `drain`.
- `decide.bound-streams` **Bound streams with `pipeline()`,** which destroys every stage on error. Decode with a streaming `TextDecoder` or joined bytes, flush held tails at end of input, and pass `end: false` when merging.
- `decide.bound-concurrency` **Bound concurrency.** Set guards before the first `await`, or share the in-flight promise (single flight). Cache the result, never a rejection; cap settled entries only (never evict an in-flight promise), delete an entry only while the map still holds that promise, and release "seen" keys on completion. Put fan-out under one shared queue with a stated failure policy.
- `decide.bound-readiness` **Bound readiness and channels.** Model readiness as explicit states; bound pre-init queues and reject waiters if init fails. Give duplex channels client-minted correlation IDs, a reply path that settles the waiter, timeouts and reject-all-on-close.
- `decide.cancel-cooperatively` **Cancel cooperatively.** `Promise.race([work, timeout])` abandons work instead of stopping it, unless an abort sits on its timeout path (before the race, or fired by its timeout) or the losing promise is kept and awaited again; read the caller first. Pass an `AbortSignal`, check it at await boundaries, and give it to every sleep or timer helper. Share one bounded-wait helper that takes the signal, and ban `Promise.race` outside it.
- `decide.free-event-loop` **Cancel needs a free event loop.** Keep sync I/O, unbounded regexes and whole-file parses off deadline or user-driven paths: slice rare loops with `setImmediate`, or offload to a `Worker` or a detached child with an external timer.
- `decide.release-handles` **Release every keep-alive handle** in `finally`: listeners, timers and async iterators (`return()`). `unref` non-essential handles, set an `error` policy per emitter, and test that finished commands exit alone.
- `decide.release-on-shutdown` **Release on shutdown; fail fast on crashes.** Set `process.exitCode` after writes in place of `process.exit`. Stop child groups in two stages (`SIGTERM`, bounded grace, `SIGKILL`), classify exits before a respawn, and on uncaught errors do bounded cleanup then exit non-zero.
- `decide.own-state` **Own state and seams.** Importing a module only defines things. Inject hosts (clock, `process`) from one wiring point, hide state in closures or `#private`, keep settle and kill with the owner, and wrap at one seam in place of patching `process` or imports.

## Done

- Every buffer, fan-out, queue and shutdown wait has an explicit bound and failure path.
- Every listener, timer, stream, iterator and child is released on normal and error exits.
