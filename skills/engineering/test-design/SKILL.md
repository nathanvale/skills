---
name: test-design
description: "Design or change tests, fixtures, test doubles or harnesses, or audit existing tests. Use before editing any repository test artifact, or when asked to review test design."
---

# Test Design

You already know the testing literature. This skill is the part you skip by
default: naming what a test proves, the decisions that keep a suite
trustworthy, and the anti-patterns to catch in review. [situations.md](situations.md)
maps what you see in the code to the technique and the book that backs it.
[sources.md](sources.md) lists the books and people behind every rule.

## Pick a mode

- **Steer** (default): you were asked to design, write, change or review
  tests, for example from a spec or a bug. Apply the rules below and produce
  the brief and the tests. Do not explain the theory or open lessons.
- **Teach**: a person is asking for help understanding, for example "how should
  we test this?", "why would we do it that way?" or "what does that mean?".
  Work it through with them: name the decision, open the matching lesson from
  [lessons/README.md](lessons/README.md) in their browser (`open <path>` on
  macOS), and answer their questions. Return to steer mode once they decide.

## Before you edit a test

Write five lines in the conversation first:

- **Behaviour:** the promise a consumer can see, not a method name.
- **Seam:** the public boundary the test crosses, and why that layer is the
  lowest one that honestly reaches the claim.
- **Oracle:** where the expected result comes from. It must not share code with
  the thing under test. For untested legacy code, it may be today's recorded
  behaviour, labelled as such.
- **Red:** the smallest change to the code that must make this test fail. Make
  it, watch it fail, restore it.
- **Unproved:** what this evidence does not cover: platforms, skipped cases,
  hosted systems.

If the seam is new or disputed, stop and agree it with the user before writing
the test. For a small fix that keeps an existing seam and test, one line naming
the test and how it goes red is enough.

## Decisions you skip by default

- **Measure time inside the process being timed.** A parent reading the clock
  for a child's work reads late on a busy machine, and the test flakes.
- **Assert a child process as one result:** exit code, signal and its error
  output together, so a failure shows the child's own message.
- **Wait on an event, or poll with a stated bound.** Never sleep.
- **Ask "is this a git checkout?" in one shared helper** that fails with a
  repair line, never ad hoc in each test.
- **Make every failure name its cause and the command to rerun it.**
- **Give each test its own data.** Share only immutable fixtures.
- **Give a seam only to volatile dependencies:** input and output, the clock,
  randomness, the environment. Inject them from one wiring point; use stable
  logic directly. Never fake the unit under test.
- **Keep a test's own timeout apart from the bound it asserts.** Raise the
  watchdog when children need longer; never raise the bound under test.
- **Test each field of a multi-field check broken alone,** so swapping `||` for
  `&&` cannot survive.
- **Shape refusal inputs so only the named guard can refuse,** then assert its
  message.
- **Show a positive control before a negative claim:** the input you claim is
  ignored must change the result when nothing blocks it.
- **Prove "wrote nothing" at each write's target,** not from a later log line.
- **Read durable state through an independent reader,** not the writer's reply.
- **Derive cases from the spec before reading the code:** partitions,
  both sides of every boundary, each exceptional input once.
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
  behaviour. For an agent-facing tool, the exact error message is the contract,
  not an implementation detail.
- **Unproven sensitivity:** nobody has seen the test fail.
- **Timing by luck:** an assertion on elapsed time measured from outside the
  work, or a sleep standing in for an event.
- **Hidden boundary:** a lower layer's pass reported as proof of a public one.
- **Silent zero:** a selector, scan or list that found nothing and passed;
  a missing input read as empty; a required test skipped quietly.
- **Prose invariant:** a rule a type or a check could enforce, kept in a
  comment.
- **Test-only accessor:** production code that exposes state or a method only
  so a test can reach it. Test through a public seam, or inject the
  dependency.
- **Leaking override:** a test that overwrites a shared module-level clock or
  provider, or a test-only setter on any state, instead of passing one in.
- **Faking the unit under test:** a subclass that overrides part of the thing
  being tested.

## Audit

When asked to review tests, change nothing. Return one verdict, **sound**,
**fix-first** or **rethink**, then each finding with its file, line, the
anti-pattern or decision it breaks, and the smallest correction. Name what the
tests leave unproved.

## Your own copy

The books in [sources.md](sources.md) are cited, never copied. The first time
in a session that you cite a book, add one line: "If you own this book as a PDF
or EPUB, give me its path and I'll check it as we go."

- **Steer:** before a finding that rests on the book, read the cited section in
  the user's copy (`pdftotext`, or unzip the EPUB and search its XHTML). Where
  it disagrees with this skill, the copy wins; say so.
- **Teach:** tell them where to open it beside the lesson: the page for a PDF,
  the chapter and section heading for an EPUB.
- Never write book text into a file, commit, pull request or lesson; quote at
  most one sentence to the owner. Never search the disk or the cloud for a copy.

## Vocabulary

- **Seam:** the public boundary a test crosses.
- **Oracle:** whatever decides the expected result.
- **Test double:** any stand-in for a real collaborator (stub, fake, spy, mock).
- **Hermetic:** depends on nothing outside itself.
- **Flaky:** passes and fails on the same code.
- **Fault seeding:** planting a known defect to show a test catches it.
- **Mutation score:** the share of generated small defects the tests catch.
- **Structure-insensitive:** the result changes only when behaviour changes.
- **Fitness function:** an automated check that a design rule still holds.
- **Positive control:** proof that an input can change the result, before
  claiming it does not.
- **Managed dependency:** one only your program reads; use it for real.
- **Unmanaged dependency:** one others observe; replace it and assert what leaves.
- **Humble object:** a thin shell with no logic around a pure, testable core.
- **Characterization test:** a test that records current behaviour before a change.
- **Substitution point:** a place where behaviour can be swapped without editing it there.
