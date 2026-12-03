# Mocking Discipline

Use this profile when introducing or auditing spies, stubs, fake timers,
environment overrides, network interception, or module mocks. Every rule is
runner-neutral, with notes where `bun test` differs from Vitest.

## Mocks as boundaries

- **Place mocks only at real system boundaries.** Mock external network
  services, wall clocks, process environment, random generators, or external
  binaries that are slow, non-deterministic, or destructive.
- **Do not mock internal collaborators or private helpers.** Mocking your own
  internal modules couples tests to implementation details, breaks safe
  refactoring, and lets integration bugs pass with green unit tests.
- **Prefer real lightweight implementations over mocks.** A real temporary
  directory, an in-memory store, a real parser, or a small stub script exercises
  real behaviour with less upkeep than a hand-scripted mock.
- **Use mock functions and spies to verify boundary inputs and outputs.** Check
  the arguments passed across a callback or port boundary and the returned
  outcome; avoid asserting exact internal call counts unless call cardinality is
  part of the public contract.
- **Name what each mock hides.** Record the real boundary replaced, the
  confidence lost, the restoration owner, and the higher-layer canary that
  proves the real integration.

## Freezing and controlling time

- **Inject a clock interface whenever you own the code.** Passing
  `{ now(): number }` or a deterministic clock collaborator avoids global timer
  patching and keeps concurrent tests isolated.
- **Restore fake clocks unconditionally in teardown.** When testing code that
  calls global `Date` or timers directly, freeze or advance time explicitly and
  restore real time in `afterEach` or `finally` so a throwing test never leaves
  later tests stuck in the past.
- **Bun versus Vitest:** Vitest provides `vi.useFakeTimers()`,
  `vi.setSystemTime()`, `vi.advanceTimersByTimeAsync()`, and
  `vi.useRealTimers()`. `bun test` provides `setSystemTime(date)` for `Date`
  and `Date.now()` (reset by calling `setSystemTime()` with no arguments in
  `afterEach`); for timer-driven logic in Bun, prefer an injected clock or
  scheduler over global fake timers.

## Globals and environment variables

- **Pass environment maps explicitly instead of mutating `process.env`.**
  Accepting an `env` parameter (or passing `env` to child processes) avoids
  process-wide mutation and makes parallel or concurrent tests safe.
- **Snapshot and restore any global or environment override in `finally`.**
  Distinguish a key that was previously `undefined` (delete it on restore) from
  a key that held an empty string, so tests never leak ambient state.
- **Bun versus Vitest:** Vitest provides `vi.stubEnv` / `vi.unstubAllEnvs` and
  `vi.stubGlobal` / `vi.unstubAllGlobals`. `bun test` does not ship built-in
  stub helpers; use a shared `withEnv(overrides, fn)` helper that saves and
  restores keys inside `finally`.

## Network interception

- **Intercept at the Hypertext Transfer Protocol (HTTP) boundary rather than
  mocking `fetch` internals.** Using Mock Service Worker (MSW) or a local
  ephemeral loopback server lets real request serialization, Uniform Resource
  Locator (URL) construction, headers, status handling, and body parsing run.
- **Cover failure modes, not only happy paths.** Exercise error status codes,
  malformed payloads, timeouts, and offline failures at the network boundary.
- **Fail loudly on unhandled outbound requests.** Configure the interceptor to
  error on any unmatched request so tests never silently hit live third-party
  services.
- **Bun versus Vitest:** Vitest works directly with MSW's Node server
  (`setupServer` with `onUnhandledRequest: "error"`). In `bun test`, an
  ephemeral `Bun.serve({ port: 0 })` local server is zero-dependency, fast, and
  avoids interceptor version quirks; verify MSW compatibility against the pinned
  Bun version if you adopt it.

## Module mocks as a last resort

- **Exhaust dependency injection, boundary adapters, local servers, and stub
  scripts before using a module mock.** Module mocks couple tests to internal
  file paths, bypass real module initialization, and frequently leak across
  test files.
- **Fake external Command Line Interface (CLI) tools with a small stub script,
  not a symlinked system binary.** A dedicated stub script in a temporary `PATH`
  directory owns its exact arguments, exit code, and output across operating
  systems.
- **Bun versus Vitest:** Vitest hoists `vi.mock()` inside an isolated worker
  per file and offers `vi.doMock()` and `vi.resetModules()`. In `bun test`,
  `mock.module()` mutates the shared module cache for the process and persists
  across tests unless manually restored, so treat `mock.module()` as a last
  resort and isolate any file that uses it.

## Type-safe mocks

- **Type every mock against the real production contract.** Use `satisfies`,
  `Parameters<typeof fn>`, and `ReturnType<typeof fn>` instead of `as any` so
  production signature changes break the test at compile time.

```ts
type Mailer = {
  send(message: { readonly to: string; readonly subject: string }): Promise<void>;
};

function createRecordingMailer(): {
  readonly mailer: Mailer;
  readonly sent: Array<{ readonly to: string; readonly subject: string }>;
} {
  const sent: Array<{ readonly to: string; readonly subject: string }> = [];
  const mailer = {
    async send(message) {
      sent.push(message);
    },
  } satisfies Mailer;
  return { mailer, sent };
}
```

- **Bun versus Vitest:** Vitest provides `vi.fn<typeof target>()` and
  `vi.mocked(fn)`. In `bun test`, type `mock<typeof target>(...)` or build a
  small typed fake checked with `satisfies`.
