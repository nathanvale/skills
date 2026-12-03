---
name: test-design
description: "Design or change tests, fixtures, test doubles or harnesses, or review existing tests. Use before editing any repository test artifact, or when asked to review test design."
---

# Test Design

You already know the testing literature. This skill is the part you skip by
default: naming what a test proves, the decisions that keep a suite
trustworthy, and the anti-patterns to catch in review.

Scan [situations.md](situations.md) before a review, before writing new code
or tests, and when a decision below does not settle the case: it maps what you
see in the code to what to reach for, its source and its lesson.
[sources.md](sources.md) lists the full sources; read it only to refresh them.

## Pick a mode

- **Steer** (default): you were asked to design, write or change tests, for
  example from a spec or a bug. Apply the rules below and produce the brief
  and the tests. Do not explain the theory or open lessons.
- **Review**: you were asked to review tests. Change nothing. Scan
  [situations.md](situations.md) first, then walk every line of the decisions
  and anti-patterns below and name the clean ones. Trace each finding through
  the code before you report it; label anything you could not trace as a
  guess. Report each finding with its file, line, the decision it breaks (or
  the anti-pattern it shows) and the smallest fix, then give one verdict:
  **sound**, **fix-first** or **rethink**. Name what the tests leave unproved.
- **Teach**: a person is asking for help understanding, for example "how should
  we test this?", "why would we do it that way?" or "what does that mean?".
  Read the code under discussion at its public seam first, and state each case
  as the caller sees it: the input there and what comes back (the brief's Seam
  and Oracle lines). Name the decision. Open its lesson in their browser
  (`open <path>` on macOS; the path is in its situations row or
  [lessons/README.md](lessons/README.md)) without reading it yourself, and
  answer their questions. Return to steer mode once they decide.

## Before you edit a test

Write five lines in the conversation first:

- **Behaviour:** the promise a consumer can see, not a method name.
- **Seam:** the public seam the test crosses, and why that layer is the
  lowest one that honestly reaches the claim.
- **Oracle:** where the expected result comes from. It must not share code with
  the thing under test. For untested legacy code, it may be today's recorded
  behaviour, labelled as such.
- **Red:** the smallest change to the code that must make this test fail (a
  seeded fault). Make it, watch it fail, restore it.
- **Unproved:** what this evidence does not cover: platforms, skipped cases,
  hosted systems.

If the seam is new or disputed, stop and agree it with the user before writing
the test. For a small fix that keeps an existing seam and test, one line naming
the test and how it goes red is enough.

## Decisions you skip by default

- **Inject a clock; measure time inside the process being timed.** Code that
  sets its own timer takes the clock or the budget as a parameter, because a
  test cannot control a literal timer. A parent reading the clock for a
  child's work reads late on a busy machine, and the test flakes.
- **Assert a child process as one result:** exit code, signal and its error
  output together, so a failure shows the child's own message.
- **Wait on an event, or poll with a stated timeout.** Never sleep.
- **Ask "is this a git checkout?" in one shared helper** that fails with a
  repair line, never ad hoc in each test.
- **Make every failure name its cause and the command to rerun it.**
- **Give each test its own data.** Share only immutable fixtures.
- **Give a seam only to volatile dependencies:** input and output, the clock,
  randomness, the environment. Inject them from one wiring point; use stable
  logic directly. Never fake the code under test.
- **Keep a test's own timeout (its watchdog) apart from the bound it asserts.**
  Raise the timeout when children need longer; never raise the bound under test.
- **Test each field of a multi-field check broken alone,** so swapping `||` for
  `&&` cannot survive.
- **Shape refusal inputs so only the named guard can refuse,** then assert its
  message.
- **Show a positive control before a negative claim:** the input you claim is
  ignored must change the result when nothing blocks it.
- **Prove "wrote nothing" at each write's target,** not from a later journal line.
- **Read durable state through an independent reader** (one that shares no code
  with the writer), not the writer's reply.
- **Derive cases from the spec before reading the code:** partitions,
  both sides of every boundary value, each exceptional input once.
- **Assert every output the operation changes,** comparing whole results.
- **Never assert calls to a stub.** A stub supplies input; only what leaves the
  process is worth asserting as a call or a message.
- **Delete a test only when it is proven redundant:** same guard, same failure,
  nothing new for a reader.
- **Select tests by changed files using the file paths written in test code,**
  not only imports.

## Anti-patterns

- **Tautological:** the expected value is computed the way the code computes it,
  so the test cannot disagree with the code.
- **Implementation-coupled:** the test breaks on a refactor that changed no
  behaviour; the opposite of structure-insensitive. For an agent-facing tool,
  the exact error message is the contract, not an implementation detail.
- **Unproven sensitivity:** nobody has seen the test fail.
- **Timing by luck:** an assertion on elapsed time measured from outside the
  work, or a sleep standing in for an event.
- **Hidden layer:** a lower layer's pass reported as proof at the public seam.
- **Silent zero:** a selector, scan or list that found nothing and passed;
  a missing input read as empty; a required test skipped quietly.
- **Prose invariant:** a rule a type or a check could enforce, kept in a
  comment.
- **Test-only accessor:** production code that exposes state or a method only
  so a test can reach it. Test through a public seam, or inject the
  dependency.
- **Leaking override:** a test that overwrites a shared module-level clock or
  provider, or a test-only setter on any state, instead of passing one in.
- **Faking the code under test:** a subclass that overrides part of the thing
  being tested.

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

- **Seam:** a place where behaviour can change without editing there; codebase-design owns the term. The public seam is the one a test crosses. _Avoid_: boundary, substitution point.
- **Oracle:** whatever decides the expected result. See also Characterization test.
- **Test double:** any object used in place of a real collaborator. _Avoid_: stand-in.
- **Stub:** a kind of Test double that supplies canned answers; never assert calls to it.
- **Fake:** a kind of Test double with a working but simpler implementation.
- **Spy:** a kind of Test double that records its calls for the test to check afterwards.
- **Mock:** a kind of Test double told which calls to expect, which checks them itself.
- **Hermetic:** depends on nothing outside itself. A temporary folder the test creates and removes counts as inside.
- **Flaky:** passes and fails on the same code.
- **Fault seeding:** adding a known defect to show a test catches it; the brief's Red step seeds one and restores it. See also Planted fault and Mutation testing.
- **Planted fault:** a seeded fault kept as a record in the repository, so the suite keeps proving it catches it. Propose one when a new bound or refusal closes a mutation gap. See also Fault seeding.
- **Mutation testing:** generating many small defects and measuring the share the tests catch (the mutation score). See also Fault seeding.
- **Structure-insensitive:** the result changes only when behaviour changes; the opposite of implementation-coupled.
- **Fitness function:** an automated check that a design rule still holds. A gate is a kind of fitness function that blocks a change.
- **Positive control:** proof that an input can change the result, before
  claiming it does not.
- **Volatile dependency:** input and output (files, network, processes), the clock, randomness or the environment. Inject it from the wiring point, the one place the program is assembled. Files are volatile, so inject them; a test still uses files only your program reads for real and replaces files others read: see also Managed dependency and Unmanaged dependency. _Avoid_: composition root (the book's name for the wiring point).
- **Managed dependency:** one only your program reads; use it for real. See also Unmanaged dependency and Volatile dependency.
- **Unmanaged dependency:** one others observe; replace it and assert what leaves. See also Managed dependency and Volatile dependency.
- **Humble object:** a thin shell with no logic around a pure, testable core.
- **Characterization test:** a test that records current behaviour before a change; its oracle is today's behaviour. See also Oracle.
