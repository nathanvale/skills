# Fixtures and Assertions

Use this profile when designing test fixtures, custom matchers, equality
testers, eventual-state checks, or failure output. Every rule is runner-neutral,
with notes where `bun test` differs from Vitest.

## Fixtures

- **Scope every fixture to the smallest lifetime it needs and guarantee
  teardown.** Create temporary folders, servers, and state per test unless setup
  is genuinely immutable and expensive; release resources in `finally` or the
  runner's teardown hook so a failing test never leaks into the next case.
- **Make fixtures type-safe.** Return a typed fixture object from a factory or
  typed test context rather than mutating untyped `let` variables across
  `beforeEach` and `afterEach` hooks.

```ts
type WorkspaceFixture = {
  readonly root: string;
  writeFile(relativePath: string, content: string): void;
};

async function withWorkspace(
  run: (workspace: WorkspaceFixture) => Promise<void>,
): Promise<void> {
  const root = createTempDir("workspace-");
  try {
    await run({
      root,
      writeFile(relativePath, content) {
        writeFileSync(join(root, relativePath), content);
      },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
```

- **Design fixtures to remove boilerplate, not to hide the seam.** Give fixture
  builders sensible defaults with partial overrides so each test states only the
  inputs relevant to its claim. Keep assertions inside the test body, not buried
  in setup helpers.
- **Bun versus Vitest:** Vitest provides `test.extend({ ... })` with per-test
  dependency injection and automatic teardown after `await use(value)`.
  `bun test` does not ship `test.extend`; use a typed `withFixture(fn)` helper
  with `try`/`finally` (or explicit resource management via `using` and
  `Symbol.asyncDispose`) for the same scoped lifecycle.

## Custom matchers and equality testers

- **Write custom matchers when tests repeatedly verify a domain contract.** A
  domain matcher (`toBeValidEnvelope`, `toExitCleanly`, `toFinishWithin`) makes
  the test read like the specification and prints a focused domain diff instead
  of a raw boolean failure.
- **Keep custom matchers type-safe in one declaration file.** Augment the test
  runner's matcher interface so callers get compile-time checking and editor
  completion on matcher arguments.
- **Use equality testers sparingly for true value-object equivalence.** Custom
  equality testers help when two values represent the same domain object (such
  as normalized paths or timestamps within printed precision). Avoid broad
  equality overrides that silently mask real regressions.
- **Bun versus Vitest:** Both `bun test` and Vitest support `expect.extend(...)`
  for custom matchers. Vitest also provides `expect.addEqualityTesters(...)`; in
  `bun test`, prefer a dedicated custom matcher or explicit normalizer helper
  rather than relying on global equality testers.

## Assertions on eventual state

- **Poll an observable condition with a bound instead of sleeping.** Fixed
  `sleep` delays are both slow on fast machines and flaky under load. Wait on an
  explicit event (a ready file, barrier, or state transition) or poll until the
  condition holds within a stated timeout and interval.
- **Wait for the completion event, not the first sign of work.** Waiting only
  for a file to exist can race a writer that has not flushed its first record
  yet; assert the actual ready state (for example, a non-empty record or open
  listening port).
- **Include the last observed state in the timeout failure.** When polling hits
  its upper bound, report what was last seen and the elapsed bound so an agent
  can diagnose why the condition never became true.
- **Bun versus Vitest:** Vitest provides `expect.poll(() => readState(), { timeout, interval })`
  and `vi.waitFor(...)`. `bun test` does not include `expect.poll`; keep one
  shared bounded `pollUntil` helper in test support.

```ts
export async function pollUntil<T>(
  read: () => Promise<T> | T,
  predicate: (value: T) => boolean,
  options: { readonly timeoutMs: number; readonly intervalMs: number; readonly label: string },
): Promise<T> {
  const deadline = Date.now() + options.timeoutMs;
  let lastValue: T | undefined;
  while (Date.now() <= deadline) {
    lastValue = await read();
    if (predicate(lastValue)) {
      return lastValue;
    }
    await Bun.sleep(options.intervalMs);
  }
  throw new Error(
    `Timed out after ${options.timeoutMs}ms waiting for ${options.label}; last observed: ${JSON.stringify(lastValue)}`,
  );
}
```

## Hard versus soft assertions and failure detail

- **Use hard assertions for preconditions and state transitions.** If a process
  failed to start or a file is missing, stop immediately so later lines do not
  throw confusing secondary errors.
- **Assert related fields of one outcome together in a single object check.**
  Asserting `expect(result.exitCode).toBe(0)` before checking `stderr` hides
  `stderr` (and any repair hint it carries) when the exit code is non-zero.
  Asserting `expect({ exitCode, signal, stderr }).toEqual({ exitCode: 0, signal: null, stderr: "" })`
  prints every field together in one diff.
- **Use soft assertions when validating independent fields of one report or
  view.** Collecting all mismatches in a single run avoids fixing one assertion
  at a time across repeated test runs.
- **Make failure messages actionable for agents and humans.** Name the bound,
  the observed value, any relevant environment factor (such as host load on
  elapsed-time checks), and the smallest repair or rerun command. Keep failure
  evidence folders on red runs when forensics are needed and print the path.
- **Bun versus Vitest:** Vitest provides `expect.soft(...)` to record multiple
  failures before failing the test. `bun test` does not ship `expect.soft`;
  group independent checks into a single `toEqual` / `toMatchObject` object
  assertion or collect mismatch strings and assert `expect(mismatches).toEqual([])`.
