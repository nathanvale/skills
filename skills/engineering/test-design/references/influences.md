# Influences and Primary Sources

Checked 2026-12-03. These public sources and books inform rule families;
reputation is not proof.

- Jarred Sumner and the Bun team: Bun execution, parallelism, runtime behaviour,
  lifecycle hooks, mocks, timers, matchers, and reporters. [Bun test runner](https://bun.sh/docs/test),
  [parallel execution](https://bun.sh/docs/test/parallel),
  [runtime behaviour](https://bun.sh/docs/test/runtime-behavior),
  [mocks](https://bun.sh/docs/test/mocks),
  [reporters](https://bun.sh/docs/test/reporters).
- Anthony Fu and the Vitest team: runner topology, test context fixtures
  (`test.extend`), extending matchers and equality testers, `expect.poll`,
  `expect.soft`, mocking, worker pools, isolation, profiling, and sharding.
  [Vitest guide](https://vitest.dev/guide/),
  [test context](https://vitest.dev/guide/test-context),
  [extending matchers](https://vitest.dev/guide/extending-matchers),
  [mocking](https://vitest.dev/guide/mocking),
  [parallelism](https://vitest.dev/guide/parallelism),
  [reporters](https://vitest.dev/guide/reporters),
  [improving performance](https://vitest.dev/guide/improving-performance).
- James M. Snell: minimal runner contracts, isolation, cancellation, and
  structured results. [Node test runner proposal](https://github.com/nodejs/node/issues/40954),
  [Node test runner](https://nodejs.org/api/test.html).
- Matteo Collina: production-like service seams and measured performance
  topology. [Fastify testing](https://fastify.dev/docs/latest/Guides/Testing/),
  [Autocannon](https://github.com/mcollina/autocannon),
  [Pino](https://github.com/pinojs/pino).
- Isaac Z. Schlueter: protocol-complete receipts, coverage limits, and selection
  completeness. [node-tap](https://tapjs.org/),
  [TAP format](https://tapjs.org/tap-format/),
  [coverage](https://tapjs.org/coverage/),
  [CLI selection](https://tapjs.org/cli/).
- Kent C. Dodds: production-user workflows, implementation-detail avoidance,
  sensitivity, mocking trade-offs, and semantic UI interaction.
  [Testing Library principles](https://testing-library.com/docs/guiding-principles/),
  [query priority](https://testing-library.com/docs/queries/about/),
  [how to know what to test](https://kentcdodds.com/blog/how-to-know-what-to-test),
  [make your test fail](https://kentcdodds.com/blog/make-your-test-fail),
  [mocking trade-offs](https://kentcdodds.com/blog/the-merits-of-mocking).
- Gerard Meszaros, *xUnit Test Patterns: Refactoring Test Code* (Addison-Wesley,
  2007): fixture lifecycle, fresh versus shared fixtures, and test double
  taxonomy (dummy, stub, spy, mock, fake).
- Martin Fowler: test double boundaries and state versus behaviour verification.
  [Mocks Aren't Stubs](https://martinfowler.com/articles/mocksArentStubs.html).
- Mock Service Worker (MSW) documentation: network-boundary interception for
  success, error, timeout, and offline cases. [MSW docs](https://mswjs.io/docs/).
- Command Line Interface Guidelines and compiler diagnostic design: actionable
  failure messages, putting repair hints at the end, and separating cause from
  remediation. [clig.dev](https://clig.dev/),
  [Rust compiler diagnostics](https://rustc-dev-guide.rust-lang.org/diagnostics.html),
  [Elm compiler errors for humans](https://elm-lang.org/news/compiler-errors-for-humans).

## Refresh

When refreshing this list, open every link and confirm the page still says
what the rule claims. Remove a source you cannot confirm, then update the
checked date. A source is evidence for a rule, not authority over it.
