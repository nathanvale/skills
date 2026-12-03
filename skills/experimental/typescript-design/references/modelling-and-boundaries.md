# Modelling with Types and Boundaries

Good TypeScript makes invalid states impossible to construct and untrusted
values impossible to use before parsing.

## Modelling with types

- **Use discriminated unions instead of boolean flags or bags of optional fields.**
  Boolean flags and optional properties allow impossible combinations such as
  `loading: true` with `error` set. A shared literal tag (`kind`, `status`, or
  `type`) lets TypeScript narrow every branch cleanly.

```ts
type FetchState<T> =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly data: T }
  | { readonly status: "failed"; readonly reason: string };
```

- **Enforce exhaustiveness with `never`.** Pass the default branch of a `switch`
  or final `else` to a helper taking `never`. Adding a new union member then
  fails at compile time at every unhandled call site.

```ts
function assertNever(value: never): never {
  throw new Error(`Unhandled case: ${String(value)}`);
}

function describeState(state: FetchState<string>): string {
  switch (state.status) {
    case "idle":
      return "waiting";
    case "loading":
      return "fetching";
    case "ready":
      return state.data;
    case "failed":
      return state.reason;
    default:
      return assertNever(state);
  }
}
```

- **Use branded (nominal) types for units, bounds, and identifiers.** TypeScript
  is structurally typed, so raw `number` or `string` lets a caller pass seconds
  where milliseconds are expected or a user identifier where a project
  identifier is expected. Attach a unique symbol brand constructed only through
  a parser. For example, `agent-cli-kernel` plans `Milliseconds`, `Bound`, and
  `AdmittedCommand` brands so raw numbers and unvalidated declarations cannot
  cross into core logic.

```ts
declare const millisecondsBrand: unique symbol;
export type Milliseconds = number & { readonly [millisecondsBrand]: true };

export function parseMilliseconds(value: number): Milliseconds {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Expected non-negative finite milliseconds, got ${value}`);
  }
  return value as Milliseconds;
}
```

  Keep the single `as` cast inside the owning constructor function where the
  invariant is proven; callers never cast to the brand directly.

- **Default to `readonly` data.** Mark object properties `readonly` and array
  parameters `readonly T[]` (or `ReadonlyArray<T>`). Immutability prevents
  callees from mutating shared fixtures, caches, or caller-owned inputs.
- **Use `as const` to preserve literal types.** Without `as const`, TypeScript
  widens `["read", "write"]` to `string[]`. With `as const`, you derive unions
  from one source of truth instead of repeating string literals.

```ts
export const MODES = ["read", "write"] as const;
export type Mode = (typeof MODES)[number];
```

- **Use `satisfies` to validate a value against a contract without widening it.**
  An explicit type annotation (`const routes: Record<string, Route> = ...`)
  erases the exact keys; `satisfies` checks the shape while preserving literal
  keys and values.

```ts
const timeouts = {
  connect: 5_000,
  request: 30_000,
} as const satisfies Record<string, number>;
```

## Boundaries: parse, do not validate

External inputs (JavaScript Object Notation (JSON) payloads, Command Line
Interface (CLI) arguments, environment variables, files, and host-supplied
objects) arrive as `unknown`. Parse them once at the edge into a trusted,
immutable domain type, and let code past the boundary trust the types.

- **Type every boundary input as `unknown`, never `any`.** `any` disables type
  checking for every value it touches; `unknown` forces narrowing before any
  property read or call.
- **Prefer parsing into a new object over boolean validation.** Validation checks
  a value and discards the proof; parsing checks and returns a typed, frozen
  copy that downstream code cannot forget to check.
- **Treat type assertions (`as`) as lies the compiler believes.** TypeScript
  performs no runtime check on `value as User`. Use `as` only inside a
  brand constructor or a low-level boundary parser immediately after proving the
  invariant, never to silence a type error in application logic.
- **Use type guards (`value is T`) and assertion functions (`asserts value is T`)
  carefully.** TypeScript trusts the return predicate without verifying that the
  function body actually checks every field of `T`. Keep predicates small,
  check every required field explicitly, and cover them with unit tests.

```ts
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
```

### Aligning with untrusted-value discipline

When parsing untrusted objects or host inputs (as required by
`agent-cli-kernel`'s untrusted-values standard):

- **Check own properties with `Object.hasOwn`.** Avoid the `in` operator and
  unchecked dynamic index reads (`record[key]`) on untrusted objects, because
  both resolve inherited `Object.prototype` members such as `toString` and
  `constructor`.
- **Read each untrusted property once into the copy you validate.** A getter
  accessor or a read after an `await` can return a different value on the second
  access. Validate and pass on the exact same local copy.
- **Validate the exact object you pass on, and freeze boundary tables.** Object
  spread drops non-enumerable properties and can let an untrusted key overwrite
  a trusted field (such as `file` or `id`) if spread in the wrong order. Freeze
  returned lookup tables so callers cannot mutate shared reference data.
- **Brand-check platform objects via their prototype getter.** `instanceof` and
  own-property checks can be spoofed with `Object.create(AbortSignal.prototype)`
  or a shadowed `byteLength` property, and `instanceof` throws on a revoked
  `Proxy`. Read the intrinsic prototype getter with `call(value)` inside a
  `try`/`catch`.
- **Compare identifiers and keys by code unit.** Do not use `localeCompare` for
  identifiers or map keys; it follows runtime locale collation and can treat
  distinct keys as equal.
- **Check `NaN` explicitly and bound every wait and traversal.** `Math.max` and
  `Math.min` propagate `NaN`, and timers above `2_147_483_647` milliseconds
  overflow 32-bit signed timers and fire immediately.
- **Treat a failed read as absent only when the error proves absence.** Check
  specifically for `ENOENT` (or the equivalent absence signal). Report
  permission, directory, or parse errors as failures instead of silently
  returning `undefined` or an empty default.
