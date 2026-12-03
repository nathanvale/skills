# State, Concurrency, and Recovery

- Assert durable state through an independent reader, not only the writer response.
- Name exclusive ownership, idempotency key, generation, or compare-and-swap boundary.
- Inject crashes before and after claim, launch, acknowledgement, checkpoint, and terminal write where duplicate or lost work is possible.
- Prove recovery produces at most one owner and does not silently abandon accepted work.
- Keep heartbeat, lease renewal, liveness, and write authority as separate concepts.
- Use deterministic clocks and barriers first; add bounded real concurrency to catch scheduling assumptions.
- Use the runner-execution profile when file or within-file concurrency, runner isolation, or test-double lifecycle changes the claim.

## Time

- Give the subject its monotonic clock through a seam it already receives, such as a run or host object, and measure every bound and elapsed time with it. A direct `performance.now()` read leaves that bound provable only by real waiting.
- Keep monotonic time and wall time on separate seams. Bounds and elapsed time are monotonic; timestamps written to records and comparisons with file times are wall time.
- An injected clock steers the decision ("has the limit passed?"); timers still schedule the wait. Pair the clock with fake timers when the test must also skip the sleep, and name which one the runner's fake timers already replace.
- Steer the clock with a variable the test sets between actions, and assert the time the subject reports or acts on.
- Negative control: put the subject back on the process clock; the test goes red.
