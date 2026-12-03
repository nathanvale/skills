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
  the thing under test.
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
- **Fake only what you do not own or cannot control:** time, network, other
  processes. Inject a clock rather than patching globals. Never fake the unit
  under test.
- **Read durable state through an independent reader,** not the writer's reply.
- **Delete a test only when it is proven redundant:** same guard, same failure,
  nothing new for a reader.
- **Select tests by changed files using the file paths written in test code,**
  not only imports.

## Anti-patterns

- **Tautological:** the expected value is computed the way the code computes it,
  so the test cannot disagree with the code.
- **Implementation-coupled:** the test breaks on a refactor that changed no
  behaviour.
- **Unproven sensitivity:** nobody has seen the test fail.
- **Timing by luck:** an assertion on elapsed time measured from outside the
  work, or a sleep standing in for an event.
- **Hidden boundary:** a lower layer's pass reported as proof of a public one.
- **Silent zero:** a selector or filter that ran no tests and passed.

## Audit

When asked to review tests, change nothing. Return one verdict, **sound**,
**fix-first** or **rethink**, then each finding with its file, line, the
anti-pattern or decision it breaks, and the smallest correction. Name what the
tests leave unproved.

## Vocabulary

- **Seam:** the public boundary a test crosses.
- **Oracle:** whatever decides the expected result.
- **Test double:** any stand-in for a real collaborator (stub, fake, spy, mock).
- **Hermetic:** depends on nothing outside itself.
- **Flaky:** passes and fails on the same code.
- **Fault seeding:** planting a known defect to show a test catches it.
- **Mutation score:** the share of generated small defects the tests catch.
- **Structure-insensitive:** the result changes only when behaviour changes.
