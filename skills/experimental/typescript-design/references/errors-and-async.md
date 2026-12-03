# Errors and Async

TypeScript tracks return types across call graphs, but it does not track thrown
exceptions or rejected promises. Design error and async boundaries around that
fact.

## Errors as values versus exceptions

- **Return typed result values for expected failures.** Domain refusals, missing
  records, invalid user input, and recoverable I/O failures are normal outcomes.
  Represent them as a discriminated union so the compiler forces every caller to
  handle the failure branch.

```ts
export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: "EMPTY_INPUT" | "INVALID_SYNTAX"; readonly message: string };
```

- **Reserve thrown exceptions for bugs and unrecoverable faults.** Throw when an
  internal invariant is violated, a required startup dependency is missing, or
  the caller cannot meaningfully recover.
- **Give every failure result a specific code and actionable detail.** Avoid a
  catch-all `"UNKNOWN_ERROR"` or reaching a refusal by elimination. Name the
  exact constraint that failed and what fixes it.
- **Model every exit path of an entry point.** If a runner or wrapper can fail
  before producing a normal envelope (for example, failing to load configuration
  or failing to write to standard output), give that outcome its own union case
  instead of returning `undefined` or silently exiting.

## Promises and untyped rejections

- **Remember that `Promise<T>` cannot type its rejection value.** In TypeScript,
  a promise's type parameter describes only the fulfilled value. Any `throw`,
  host error, or third-party bug inside an async function can reject with any
  `unknown` value, so `catch` always receives `unknown` (under
  `useUnknownInCatchVariables`, enabled by `strict`).
- **Keep expected failures in the fulfilled channel.** When callers must branch
  on expected async failures, return `Promise<Result<T, E>>` instead of
  rejecting. Then TypeScript checks every failure branch at compile time.

```ts
export type ReadConfigResult =
  | { readonly ok: true; readonly config: AppConfig }
  | { readonly ok: false; readonly code: "NOT_FOUND" | "UNREADABLE"; readonly detail: string };

export async function readConfig(path: string): Promise<ReadConfigResult> {
  try {
    const text = await Bun.file(path).text();
    return parseConfig(text);
  } catch (error: unknown) {
    if (isErrnoException(error) && error.code === "ENOENT") {
      return { ok: false, code: "NOT_FOUND", detail: `Missing config: ${path}` };
    }
    return { ok: false, code: "UNREADABLE", detail: formatError(error) };
  }
}
```

- **Narrow `unknown` errors at `catch` boundaries.** Never annotate `catch (e: any)`
  or assume `e instanceof Error` without checking. Write a small helper that
  extracts a message safely from `Error`, plain objects, and primitives.

## Async functions and concurrency

- **Prefer `async`/`await` over nested `.then()` chains.** `async`/`await` keeps
  control flow linear, preserves stack frames, and unifies synchronous throws
  and rejected promises inside one `try`/`catch`.
- **Declare explicit `Promise<T>` return types on exported and boundary async
  functions.** Explicit return types catch accidental `undefined` returns,
  prevent unintended return-type widening from leaking into callers, and make
  module contracts readable without inspecting the body.
- **Choose settlement semantics deliberately.** `Promise.all` rejects as soon as
  one task fails while sibling tasks keep running in the background. When
  teardown must wait for every child or file handle to finish before removing a
  temporary directory, use `Promise.allSettled` and inspect every outcome.
- **Flush output streams before exiting.** Calling `process.exit` does not wait
  for buffered writes on a slow pipe to drain. Await stream completion or set
  `process.exitCode` and let the process exit naturally.

## Top-level `await`

- **Restrict top-level `await` to entry points.** Top-level `await` blocks
  evaluation of every module that imports it and makes module import order
  asynchronous and harder to test. Use it only in top-level scripts or
  Command Line Interface (CLI) entry files; keep library modules synchronous at
  import time and expose an explicit async `init` or `run` function.
