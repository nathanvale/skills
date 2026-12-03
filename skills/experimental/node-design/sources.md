# Sources

Checked 2026-12-03. These sources back the decisions in [situations.md](situations.md).
Name the book, chapter and section in a finding instead of restating its content.

## Books

- Casciaro and Mammino, *Node.js Design Patterns*, 3rd edition (Packt, 2020), cited by chapter number, chapter title and section name:
  - Chapter 1, The Node.js Platform: Blocking I/O; Event demultiplexing; The reactor pattern; Libuv, the I/O engine of Node.js; Run the latest JavaScript with confidence; Small surface area; Simplicity and pragmatism.
  - Chapter 2, The Module System: The module cache; Modifying other modules or the global scope; Default exports and imports; Mixed exports; Async imports; Circular dependencies; Circular dependency resolution; Read-only live bindings; Modifying other modules; Missing references in ESM; Module identifiers; ESM and CommonJS differences and interoperability.
  - Chapter 3, Callbacks and Events: An unpredictable function; Unleashing Zalgo; Using synchronous APIs; Guaranteeing asynchronicity with deferred execution; Propagating errors; Uncaught exceptions; EventEmitter and memory leaks; EventEmitter versus callbacks; Synchronous and asynchronous events.
  - Chapter 4, Asynchronous Control Flow Patterns with Callbacks: Fixing race conditions with concurrent tasks; Limited parallel execution; Limiting concurrency; Globally limiting concurrency; Queues to the rescue; Refining the TaskQueue.
  - Chapter 5, Asynchronous Control Flow Patterns with Promises and Async/Await: What is a promise?; Promises/A+ and thenables; Creating a promise; Sequential execution and iteration; Parallel execution; The promise API; Limited parallel execution; Promisification; Antipattern: using async/await with Array.forEach for serial execution; The "return" versus "return await" trap; The problem with infinite recursive promise resolution chains.
  - Chapter 6, Coding with Streams: Discovering the importance of streams; Buffering versus streaming; Spatial efficiency; Getting started with streams; Readable streams; Writable streams; Backpressure; Transform streams; Implementing Transform streams; PassThrough streams (Observability, Late piping, Lazy streams); Connecting streams using pipes; Pipes and error handling; Better error handling with pipeline(); Asynchronous control flow patterns with streams (Sequential execution, Unordered parallel execution, Unordered limited parallel execution, Ordered parallel execution); Piping patterns (Combining streams, Forking streams, Merging streams, Multiplexing and demultiplexing).
  - Chapter 7, Creational Design Patterns: Factory (Decoupling object creation and implementation, A mechanism to enforce encapsulation, Building a simple code profiler); Builder (Implementing a URL object builder); Revealing Constructor (Building an immutable buffer, In the wild); Singleton; Wiring modules (Singleton dependencies, Dependency Injection).
  - Chapter 8, Structural Design Patterns: Proxy (Techniques for implementing proxies, A comparison of the different proxying techniques, Creating a logging Writable stream, Additional capabilities and limitations of the Proxy object); Decorator (Techniques for implementing decorators, Decorating a LevelUP database, The line between proxy and decorator); Adapter (Using LevelUP through the filesystem API).
  - Chapter 9, Behavioral Design Patterns: Strategy (Multi-format configuration objects); State (Implementing a basic failsafe socket); Template (A configuration manager template); Iterator (Async iterators, Async iterators and Node.js streams); Middleware (Middleware as a pattern, Creating a middleware framework for ZeroMQ); Command (The Task pattern, A more complex command).
  - Chapter 11, Advanced Recipes: Dealing with asynchronously initialized components (Local initialization check, Delayed startup, Pre-initialization queues); Asynchronous request batching and caching (Batching and caching with promises, Batching requests, Optimal asynchronous request caching, Caching requests, Notes about implementing caching mechanisms); Canceling asynchronous operations (A basic recipe for creating cancelable functions, Wrapping asynchronous invocations, Cancelable async functions with generators); Running CPU-bound tasks (Interleaving with setImmediate, Using external processes, Implementing a process pool, Using worker threads, Running CPU-bound tasks in production).
  - Chapter 12, Scalability and Architectural Patterns: Cloning and load balancing (Resiliency and availability with the cluster module, Zero-downtime restart).
  - Chapter 13, Messaging and Integration Patterns: Fundamentals of a messaging system (Asynchronous messaging, queues, and streams; Message types); Publish/Subscribe (Reliable messaging with streams: Streams versus message queues); Request/Reply patterns (Correlation Identifier, Implementing a request/reply abstraction).

## Runtime and tooling notes

- The 2020 edition predates `AbortSignal` in Node core APIs and web streams on child processes. Cooperative cancellation uses `AbortController`/`AbortSignal`, and Bun notes mark where a rule **holds**, must be **adapted** (for example `Bun.spawn`, web `ReadableStream`, `import.meta.main`, `mock.module`), or is **not applicable** (such as `UV_THREADPOOL_SIZE` and CLI `cluster`).
- Lint and compiler gates name standard ESLint, typescript-eslint (`return-await`, `no-floating-promises`, `no-misused-promises`), and TypeScript compiler options (`verbatimModuleSyntax`, `noUncheckedSideEffectImports`, `allowImportingTsExtensions`).

## Your own copy

If the person owns a PDF or EPUB of *Node.js Design Patterns* in their book library, cite from memory by chapter and open the copy only when unsure, resting on a specific detail or edge case, pushed back on, or in teach mode (see [SKILL.md](SKILL.md)).
Never copy book text or code listings into a repository, commit, pull request or lesson, and never search for a copy.

## Refresh

When refreshing this list, confirm each chapter title and section heading still matches the edition cited, and re-verify every Bun adaptation against the pinned runtime version. Remove any claim you cannot confirm, then update the checked date. A source is evidence for a rule, not authority over it.
