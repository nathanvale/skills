# Situations

Find the row that matches what you see in the code.

Each row names the book or source that backs it; see [sources.md](sources.md).

| You see | Reach for | Source |
| --- | --- | --- |
| A pure function with many input shapes | Table-driven cases, or a property-based test checked against an invariant | Hunt and Thomas, *The Pragmatic Programmer*, topic 42 |
| Code that writes durable state that must survive a crash | Kill the process before each storage call and check what is left | Kleppmann, *Designing Data-Intensive Applications*, chapter 7; Pillai et al., OSDI 2014 |
| Two processes or threads racing on one resource | Force the bad order through a pause point the test controls; an executable model for every order | Vance, *Quality Code*, chapter 13; Goetz, *Java Concurrency in Practice*, chapter 12 |
| Behaviour that depends on time: timeouts, deadlines, retries | Inject a clock; measure inside the process being timed | Freeman and Pryce, *Growing Object-Oriented Software*, chapter 27 |
| A command's exit code, signals, streams | A real child process at the public entry | Freeman and Pryce, chapter 5 |
| Logic that does not need a real process | An in-process test at the same public seam | Freeman and Pryce, chapter 1; Kent C. Dodds, Testing Trophy |
| A tool you do not own: git, the network, a database | Wrap it in your own adapter; fake the adapter; test the adapter once against the real tool | Freeman and Pryce, chapter 8; Fowler, *Patterns of Enterprise Application Architecture*, Gateway |
| Stored data whose layout may change | Read it through one reader seam, not the files | Freeman and Pryce, chapter 24; Fowler, Repository |
| A new refusal or bound | A planted fault the test must catch | Fowler, *Refactoring*, chapter 4 |
| "Are these tests good enough?" | Planted faults, then a sampled mutation run | Fowler, *Refactoring*, chapter 4; Google, State of Mutation Testing |
| A test that sometimes fails | Remove the non-determinism; never widen the bound; quarantine only while fixing | Fowler, Eradicating Non-Determinism in Tests |
| A test that may be redundant | Delete only if it adds no confidence and tells a reader nothing new | Beck, *Test-Driven Development by Example*, chapter 32 |
| A slow suite | Presubmit runs fast hermetic tests; slower ones run after merge | *Software Engineering at Google*, chapter 23 |

## By kind of boundary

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
