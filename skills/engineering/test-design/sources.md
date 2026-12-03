# Sources

Checked 2026-12-03. These sources inform rule families; reputation is not proof.

- Jarred Sumner: Bun execution, parallelism, runtime behaviour, mocks, and reporters. [Bun test runner](https://bun.sh/docs/test), [parallel execution](https://bun.sh/docs/test/parallel), [runtime behaviour](https://bun.sh/docs/test/runtime-behavior), [mocks](https://bun.sh/docs/test/mocks), [reporters](https://bun.sh/docs/test/reporters).
- James M. Snell: minimal runner contracts, isolation, cancellation, and structured results. [Node test runner proposal](https://github.com/nodejs/node/issues/40954), [Node test runner](https://nodejs.org/api/test.html).
- Matteo Collina: production-like service seams and measured performance topology. [Fastify testing](https://fastify.dev/docs/latest/Guides/Testing/), [Autocannon](https://github.com/mcollina/autocannon), [Pino](https://github.com/pinojs/pino).
- Isaac Z. Schlueter: protocol-complete receipts, coverage limits, and selection completeness. [node-tap](https://tapjs.org/), [TAP format](https://tapjs.org/tap-format/), [coverage](https://tapjs.org/coverage/), [CLI selection](https://tapjs.org/cli/).
- Anthony Fu: runner topology, watch/run separation, transforms, projects, shards, and agent-readable output. [Vitest guide](https://vitest.dev/guide/), [parallelism](https://vitest.dev/guide/parallelism), [reporters](https://main.vitest.dev/guide/reporters), [performance](https://main.vitest.dev/guide/improving-performance).
- Kent C. Dodds: production-user workflows, implementation-detail avoidance, sensitivity, mocking trade-offs, and semantic UI interaction. [Testing Library principles](https://testing-library.com/docs/guiding-principles/), [query priority](https://testing-library.com/docs/queries/about/), [how to know what to test](https://kentcdodds.com/blog/how-to-know-what-to-test), [make your test fail](https://kentcdodds.com/blog/make-your-test-fail), [mocking trade-offs](https://kentcdodds.com/blog/the-merits-of-mocking).
- Kent Beck: test properties and their trade-offs (predictive, deterministic, fast, specific, structure-insensitive). [Test Desiderata](https://testdesiderata.com/).
- Martin Fowler: removing non-determinism and quarantining flaky tests; test impact analysis. [Eradicating non-determinism in tests](https://martinfowler.com/articles/nonDeterminism.html), [test impact analysis](https://martinfowler.com/articles/rise-test-impact-analysis.html).
- Software Engineering at Google: presubmit and post-submit, hermetic tests. [Continuous integration](https://abseil.io/resources/swe-book/html/ch23.html).

## Books

[situations.md](situations.md) cites these by chapter. Name them in a finding instead of restating their content.

- Martin Fowler, *Refactoring*, 2nd edition (2018), chapter 4, "Building Tests".
- Martin Fowler, *Patterns of Enterprise Application Architecture* (2002): Gateway, Repository, Service Stub.
- Kent Beck, *Test-Driven Development by Example* (2002), part III and chapter 32.
- Steve Freeman and Nat Pryce, *Growing Object-Oriented Software, Guided by Tests* (2009), chapters 1, 5, 8 and 23 to 27.
- Stephen Vance, *Quality Code* (2013), chapters 1, 3, 5 and 13.
- Brian Goetz et al., *Java Concurrency in Practice* (2006), chapter 12.
- Martin Kleppmann, *Designing Data-Intensive Applications* (2017), chapters 3, 7 and 12.
- Andrew Hunt and David Thomas, *The Pragmatic Programmer*, 20th anniversary edition (2019), topics 23 to 25, 41, 42 and 51.
- Kent C. Dodds, Testing JavaScript (course) and [The Testing Trophy](https://kentcdodds.com/blog/the-testing-trophy-and-testing-classifications).
- Titus Winters, Tom Manshreck and Hyrum Wright (editors), *Software Engineering at Google* (2020), chapter 23.
- Thanumalayan Sankaranarayana Pillai et al., [All File Systems Are Not Created Equal](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/pillai), OSDI 2014.
- Goran Petrović and Marko Ivanković, [State of Mutation Testing at Google](https://research.google/pubs/state-of-mutation-testing-at-google/), ICSE 2018.
- Neal Ford, Mark Richards, Pramod Sadalage and Zhamak Dehghani, *Software Architecture: The Hard Parts* (2021), chapters 1 and 5: fitness functions.
- Mark Seemann and Steven van Deursen, *Dependency Injection Principles, Practices, and Patterns* (2019), chapters 1, 5 and 10: volatile dependencies, composition root, narrow interfaces.
- Bertrand Meyer, *Object-Oriented Software Construction*, 2nd edition (1997), chapter 11: design by contract and class invariants.
- Christian Clausen, *Five Lines of Code* (2021), chapter 7: teaching the compiler invariants.
- Robert C. Martin, *Clean Code* (2008), chapter 9: unit tests.
- Len Bass, Paul Clements and Rick Kazman, *Software Architecture in Practice*, 4th edition (2021): testability. Its advice on test-only accessors is not followed here.
- J.B. Rainsberger, interview in Kent C. Dodds' Testing JavaScript: contract tests for test doubles.
- agent-cli-kernel: `docs/standards/` (test proof, test harness, planted faults, single-witness lessons), its planted-fault records, and the evidence gathered on 3 December 2026 (mutation run, bug replay, flaky-test reruns, repair drill); pull request 241 for the run clock (`RunControl.now`).
- Vladimir Khorikov, *Unit Testing: Principles, Practices, and Patterns* (2020): the four pillars, managed and unmanaged dependencies, humble objects, testing the database.
- Maurício Aniche, *Effective Software Testing* (2022): specification-based and structural testing, contracts, property-based testing, test doubles, test code quality.
- Michael C. Feathers, *Working Effectively with Legacy Code* (2004): characterization tests, effect sketches and pinch points, sprout and wrap, dependency-breaking techniques (those that need a test-only setter or override are not followed here).

## Owned copies

These books are cited by chapter, item or section and never copied. A person
who owns a PDF or EPUB can give its path once; it is kept in their book
library and checked when a claim needs it (see [owned-copies.md](owned-copies.md)).

## Refresh

When refreshing this list, open every link and confirm the page still says
what the rule claims. Remove a source you cannot confirm, then update the
checked date. A source is evidence for a rule, not authority over it.
