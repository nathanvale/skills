# Situations

Find the row that matches what you see in the code.

Each row names the book or source that backs it. [sources.md](sources.md) holds the full list; read it only to refresh it. Before you cite a book, chapter, item or section from a row, read [owned-copies.md](owned-copies.md).

| Id | You see | Reach for | Source | Lesson |
| --- | --- | --- | --- | --- |
| `row.table-cases` | A pure function with many input shapes | Table-driven cases, or a property-based test checked against an invariant | Hunt and Thomas, *The Pragmatic Programmer*, topic 42 | [0002](lessons/0002-table-driven-and-property-based-tests.html) |
| `row.crash-consistency` | Code that writes durable state that must survive a crash | Kill the process before each storage call and check what is left | Kleppmann, *Designing Data-Intensive Applications*, chapter 7; Pillai et al., OSDI 2014 | [0003](lessons/0003-crash-consistency-and-durable-state.html) |
| `row.races` | Two processes or threads racing on one resource | Force the bad order through a pause point the test controls; an executable model for every order | Vance, *Quality Code*, chapter 13; Goetz, *Java Concurrency in Practice*, chapter 12 | [0004](lessons/0004-testing-races-and-concurrency.html) |
| `row.time` | Behaviour that depends on time: timeouts, deadlines, retries | Inject a clock or the budget; measure inside the process being timed | Freeman and Pryce, *Growing Object-Oriented Software*, chapter 27 | [0005](lessons/0005-testing-time-and-injecting-a-clock.html) |
| `row.direct-clock-read` | A limit or elapsed time measured with a direct `performance.now()` read | Give the code its monotonic clock through a seam it already receives (a run or host object) and measure every limit and elapsed time with it; keep wall time for record timestamps and file-time comparisons on its own seam. Set the clock from a variable between actions and assert the time the code reports or acts on; add fake timers only to skip the sleep, and name which clock they replace. Negative control: back on the process clock, the test goes red | agent-cli-kernel pull request 241 (`RunControl.now`) | [0005](lessons/0005-testing-time-and-injecting-a-clock.html) |
| `row.command-process` | A command's exit code, signals, streams | A real child process at the public entry; assert its exit code, signal and error output as one result, so a failure shows the child's own message | Freeman and Pryce, chapter 5 | [0006](lessons/0006-testing-command-line-processes.html) |
| `row.in-process-seam` | Logic that does not need a real process | An in-process test at the same public seam | Freeman and Pryce, chapter 1; Kent C. Dodds, Testing Trophy | [0007](lessons/0007-in-process-tests-at-the-public-seam.html) |
| `row.outside-dependency` | A dependency outside your process | First ask who else sees it. Managed (only your program reads it, like your own files): use it for real and check final state. Unmanaged (others see it: output, exit status, network, files others read): replace it at the last link you own and assert exactly what leaves | Khorikov, *Unit Testing*, 8.2 and 9.1; Freeman and Pryce, chapter 8 | [0008](lessons/0008-wrapping-tools-you-do-not-own.html) |
| `row.stored-layout` | Stored data whose layout may change | Read it through one reader seam, not the files. A frozen layout can be read directly | Freeman and Pryce, chapter 24; Fowler, Repository | [0009](lessons/0009-reading-stored-data-through-a-reader-seam.html) |
| `row.new-refusal-or-bound` | A new refusal or bound | A seeded fault the test must catch | Fowler, *Refactoring*, chapter 4 | [0010](lessons/0010-fault-seeding-and-proving-red.html) |
| `row.suite-strength` | "Are these tests good enough?" | Seeded faults; then a coverage map to find code no test runs; then a sampled mutation run on covered lines only | Fowler, *Refactoring*, chapter 4; Google, State of Mutation Testing | [0011](lessons/0011-mutation-testing-and-suite-strength.html) |
| `row.flaky-test` | A test that sometimes fails | Measure its margin first; remove the non-determinism; never widen the bound under test; fix or delete it | Fowler, Eradicating Non-Determinism in Tests; Clausen, *Five Lines of Code* | [0012](lessons/0012-eradicating-flaky-tests.html) |
| `row.redundant-test` | A test that may be redundant | Delete only if it adds no confidence and tells a reader nothing new | Beck, *Test-Driven Development by Example*, chapter 32 | [0013](lessons/0013-when-to-delete-a-redundant-test.html) |
| `row.slow-suite` | A slow suite | Presubmit runs fast hermetic tests; slower ones run after merge | *Software Engineering at Google*, chapter 23 | [0001](lessons/0001-hermetic-tests-presubmit-post-submit.html) |
| `row.direct-volatile-read` | Code that reads the clock, randomness, environment or files directly | Inject it from the one place the program is wired; give stable logic no seam | van Deursen and Seemann, *Dependency Injection*, 1.3 and 5.1 |  |
| `row.module-level-provider` | A module-level "current" clock or provider that tests overwrite | Pass the dependency in; overrides leak between parallel tests | van Deursen and Seemann, 5.2 and 5.3 |  |
| `row.wide-fake` | A fake that stubs members the code never calls | Narrow the interface to what the consumer uses | van Deursen and Seemann, 10.3 |  |
| `row.fake-contract` | A fake standing in for a real collaborator | A contract test that the fake and the real thing both pass | J.B. Rainsberger, Testing JavaScript interview |  |
| `row.structural-rule` | A structural rule kept in prose or review: layers, imports, cycles | An automated check (a fitness function); legitimate exceptions in a reviewed exclusion file, never a loosened check | Ford et al., *Software Architecture: The Hard Parts*, chapters 1 and 5 |  |
| `row.invariant-comment` | An invariant written in a comment | typescript-design owns this row; follow its situations.md | Clausen, *Five Lines of Code*, 7.3 |  |
| `row.stateful-module` | A stateful module: a journal, lease or state machine | Check its invariant after construction and after every public operation | Meyer, *Object-Oriented Software Construction*, 11.8 |  |
| `row.several-guards` | Several guards or conditions that could refuse one input, or a list of bad values run through them | One case per condition, broken alone with the rest passing, asserting its message; see the guard decision in SKILL.md | Kernel mutation run, 3 December 2026; agent-cli-kernel `docs/standards/test-proof.md` |  |
| `row.ignored-input` | A test claiming code ignores an input | First show the input changes the result when nothing blocks it | agent-cli-kernel commit 315de28 |  |
| `row.wrote-nothing` | A claim that something wrote nothing | Inspect each write's target; a later journal line proves nothing | agent-cli-kernel commits f754f36, 8cbec55 |  |
| `row.write-fails-after-bytes` | A write whose call can fail after its bytes land | Inject the failure after the write, and check the records still agree | Independent review of the state-journal model, 3 December 2026 |  |
| `row.executable-model` | An executable model of the code | Check the model has every failure path the code has, no guard the code lacks, and no invariant that can never fail | Independent review of the state-journal model, 3 December 2026 |  |
| `row.past-bug` | A bug fixed in the past | Re-seed the old defect on today's code and confirm a test still catches it | Kernel bug replay: 3 of 23 old fixes had lost their test |  |
| `row.server-port` | A server or listener in a test | Bind port 0 and read the chosen port back | Kent C. Dodds, Testing JavaScript, Node backends |  |
| `row.decide-and-do` | Code that both decides and does input or output | Split it: a pure decision core tested by its output, and a thin shell with a few real-process tests | Khorikov, *Unit Testing*, 6.3 and 7.1 (humble object) |  |
| `row.effects-as-values` | Logic that must cause side effects | Return the effects as values, apply them in the shell; test the values with no mocks | Khorikov, 7.4 |  |
| `row.two-call-operation` | A test that must call two methods to finish one operation | Fix the production interface so one call completes it | Khorikov, 3.1 |  |
| `row.hard-private-method` | A private method that is hard to reach from a test | Extract the concept hiding there, or delete dead code; never widen visibility | Khorikov, 11.1 |  |
| `row.files-database-locks` | Tests against files, a database or locks | Clean at the start, not the end; a fresh handle per phase; never a lookalike in-memory store, which hides rename and lock behaviour | Khorikov, chapter 10 |  |
| `row.worth-keeping` | Deciding whether a test is worth keeping | Score it on catching regressions, surviving refactors, speed and upkeep; a zero on any one means drop it | Khorikov, 4.4 |  |
| `row.several-inputs-outputs` | A function with several inputs and outputs to test | Derive cases from the spec first: partitions per input and per interacting pair, each boundary value from both sides, each exceptional input once; then check coverage; then read the code | Aniche, *Effective Software Testing*, chapter 2 |  |
| `row.joined-conditions` | A guard with several joined conditions | Modified condition/decision coverage (MC/DC): one case per condition showing it alone flips the result (N plus one cases); a condition that never can is redundant | Aniche, chapter 3, section 3.4 |  |
| `row.uncovered-line` | A line that no test covers | Decide whether it is a missed case, a gap in the spec, or deliberate, and record the decision | Aniche, chapter 3 |  |
| `row.flag-or-output-change` | A change to a command's flags or output shape | Accepting fewer inputs or promising less output breaks callers. Accepting more inputs or promising more output is safe only when callers ignore unknown fields; check closed schemas and exact-output consumers first | Aniche, chapter 4 |  |
| `row.query-and-command` | A method that both returns a value and changes the world | Split it: stub the query, check the command method's effect | Aniche, chapter 6 |  |
| `row.covered-not-checked` | A covered method you suspect is never really checked | Replace its body with a trivial value; if the suite stays green it was covered but not tested | Aniche, chapter 9 |  |
| `row.parts-unit-tested` | Parts each unit-tested on their own | One test that builds them the way production wires them, with a few realistic inputs | Aniche, chapter 9 |  |
| `row.many-doubles` | A test that needs many doubles, a huge file, or an urge to test a private function | Treat it as design feedback and change the production code | Aniche, chapter 7 |  |
| `row.untested-code-change` | Code you must change that has no tests | Characterization tests first: record what it does now, label it current behaviour (not correct), flag anything suspicious, then change it | Feathers, *Working Effectively with Legacy Code*, chapter 13 |  |
| `row.where-to-test` | Deciding where to test a change | Trace its effects forward and test at the narrowest point where the difference shows; then edit the change point and watch that test go red | Feathers, chapters 11 and 12 |  |
| `row.passing-other-branch` | A passing test that might not run the line you change | Check it cannot pass through another branch with the same answer | Feathers, chapter 13 |  |
| `row.new-behaviour-legacy` | New behaviour needed inside untested code | Put it in a new tested function or a wrapper; make only mechanical edits to the old code; test the call into the new code too | Feathers, chapters 2 and 6 |  |
| `row.module-cannot-load` | A module that cannot load in a test | Move the pure logic into a module that never imports the troublesome one | Feathers, Part III, adapted to ES modules |  |
| `row.cannot-build` | Something you cannot build in a test | Write a test that only constructs it, to list the blockers; then use it real, pass a test double that throws if touched, or narrow the type it needs | Feathers, chapter 9 |  |
| `row.swap-dependency` | A dependency to swap in TypeScript | Pass a function, or a small record of functions, in from the wiring point; a narrow type alias or `Pick` instead of a wide interface type | Feathers, Part III, adapted |  |
| `row.refactor-before-tests` | Refactoring code before any test exists | Extract the smallest nameable pieces, one change per edit; keep automated edits in separate commits; a green type check is not a behaviour check | Feathers, chapters 22 and 23 |  |

## By kind of external system

- **Command-line programs:** run the public executable for any claim about
  parsing, help, streams, signals or exit status. Keep machine-readable stdout
  pure and assert stdout and stderr separately. Human output and agent output
  are separate contracts even from one executable.
- **Durable state and recovery:** inject crashes before and after each claim,
  write and acknowledgement where work could be lost or duplicated. Prove
  recovery leaves at most one owner. Keep lease, heartbeat and write authority
  as separate ideas.
- **Runtimes and CI:** reproduce the exact tested ref before changing a test
  that is red in CI and green locally. Treat a missing platform as unproved,
  not passed. Retries diagnose; they never make a flaky test count as green.
- **Packaging and hosts:** built output does not prove install, discovery or
  activation. Use a fresh isolated install for first-run claims, and fail
  visibly when a required host is missing.
- **Browsers and UI:** observe what the user sees, by role and accessible name.
  An adapter test does not prove a real browser. Screenshots are secondary
  unless pixels are the contract.
- **The runner itself:** confirm the selector ran the expected number of tests.
  Treat file isolation, file concurrency and in-file concurrency as separate
  settings. Measure before changing workers, isolation or shards.
- **Test selection and shared helpers:** select tests by changed files using the file paths written in test code, as well as imports. Ask "is this a git checkout?" in one shared helper that fails with a repair line.
- **Timeouts:** keep a test's own timeout (its watchdog) apart from the bound it asserts. Raise the timeout when children need longer; the bound under test stays as it is.
