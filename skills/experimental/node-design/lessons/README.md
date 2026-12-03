# Lessons

Short lessons for people. In teach mode, open one for the person to read.
Answer from the skill and the book, not from the lesson.

| Topic | Lesson | Source |
| --- | --- | --- |
| One timing per function (no Zalgo) | [0001](0001-one-timing-per-function.html) | Casciaro and Mammino, ch. 3, Callbacks and Events, "Unleashing Zalgo"; ch. 5, "Promises/A+ and thenables" |
| Promise traps and one failure channel | [0002](0002-promise-traps-and-failure-channels.html) | Casciaro and Mammino, ch. 3, "Propagating errors"; ch. 5, "The \"return\" versus \"return await\" trap", "Antipattern: using async/await with Array.forEach for serial execution" |
| Bound buffers and respect backpressure | [0003](0003-bound-buffers-and-backpressure.html) | Casciaro and Mammino, ch. 6, Coding with Streams, "Spatial efficiency", "Backpressure" |
| Compose with `pipeline()` and handle split chunks | [0004](0004-pipelines-and-split-chunks.html) | Casciaro and Mammino, ch. 6, Coding with Streams, "Better error handling with pipeline()", "Implementing Transform streams", "Forking streams", "Merging streams" |
| Races without threads, bounded concurrency and promise caching | [0005](0005-races-concurrency-and-batching.html) | Casciaro and Mammino, ch. 4, "Fixing race conditions with concurrent tasks", "Globally limiting concurrency"; ch. 11, "Batching and caching with promises", "Caching requests" |
| A timeout is not cancellation | [0006](0006-timeout-is-not-cancellation.html) | Casciaro and Mammino, ch. 11, Advanced Recipes, "Canceling asynchronous operations", "A basic recipe for creating cancelable functions" |
| Keep the event loop free | [0007](0007-keep-the-event-loop-free.html) | Casciaro and Mammino, ch. 1, "Blocking I/O"; ch. 3, "Using synchronous APIs", "Guaranteeing asynchronicity with deferred execution"; ch. 11, "Running CPU-bound tasks" |
| Handles, listeners and clean process exit | [0008](0008-handles-listeners-and-clean-exit.html) | Casciaro and Mammino, ch. 1, "The reactor pattern"; ch. 3, "EventEmitter and memory leaks", "Propagating errors"; ch. 9, "Async iterators" |
| Graceful shutdown, child exit classification and fail-fast crashes | [0009](0009-graceful-shutdown-and-fail-fast.html) | Casciaro and Mammino, ch. 3, "Uncaught exceptions"; ch. 12, "Resiliency and availability with the cluster module", "Zero-downtime restart" |
| Stateless modules, runtime privacy and owned seams | [0010](0010-stateless-modules-and-owned-seams.html) | Casciaro and Mammino, ch. 2, "The module cache", "Modifying other modules or the global scope"; ch. 7, "Decoupling object creation and implementation", "Revealing Constructor"; ch. 8, "A comparison of the different proxying techniques" |
| Pre-initialisation queues, correlated channels and logs vs queues | [0011](0011-ready-queues-and-channel-protocols.html) | Casciaro and Mammino, ch. 9, "State"; ch. 11, "Pre-initialization queues"; ch. 13, "Correlation Identifier", "Message types", "Streams versus message queues" |
