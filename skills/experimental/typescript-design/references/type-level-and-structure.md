# Type-Level Programming and Structure

Use TypeScript's type operators to eliminate duplication at boundaries, not to
build clever puzzles. Keep domain code built from plain data and functions.

## Type-level programming with restraint

- **Derive types from one runtime source of truth with type operators.** Use
  `typeof`, `keyof`, `keyof typeof`, indexed access (`T["key"]`), and tuple
  indexing (`T[number]`) so runtime tables and static types cannot drift.

```ts
const STATUS_CODES = {
  ok: 200,
  notFound: 404,
  conflict: 409,
} as const;

type StatusName = keyof typeof STATUS_CODES;
type StatusCode = (typeof STATUS_CODES)[StatusName];
```

- **Reach for built-in utility types before writing custom ones.** Standard
  utilities (`Partial`, `Required`, `Pick`, `Omit`, `Record`, `Readonly`,
  `Exclude`, `Extract`, `NonNullable`, `ReturnType`, `Parameters`, `Awaited`)
  are immediately recognized by every reader and tool.
- **Keep mapped and conditional types shallow.** A single-level mapped type
  (`{ readonly [K in keyof T]: ... }`) or a straightforward conditional type
  with `infer` (for example, unwrapping a `Promise` or array element) is clear
  and maintainable.

```ts
type ElementOf<T> = T extends readonly (infer Item)[] ? Item : T;
```

- **Watch out for distributive conditional types.** When `T` is a naked type
  parameter in `T extends U ? X : Y`, TypeScript distributes over unions. Wrap
  both sides in a tuple (`[T] extends [U] ? X : Y`) when you want to test the
  union as a whole.
- **Stop when type cleverness costs more than it gives.** Deeply nested
  conditionals, recursive template-literal parsers, and multi-parameter generic
  inference chains produce opaque compiler errors, slow down editor feedback,
  and confuse both humans and agents. If a type takes more than a few seconds to
  read, replace it with explicit named types or a small runtime parser.

## Classes versus functions and composition

- **Prefer plain `readonly` data and pure functions for domain logic.** Plain
  objects serialize cleanly to JavaScript Object Notation (JSON), work directly
  with structural typing and discriminated unions, and are trivial to test
  without constructor setup.
- **Use classes only when lifecycle or runtime identity requires them.** Good
  fits include stateful resources with explicit setup/teardown (connections,
  process handles, fake clocks) and custom `Error` subclasses.
- **Prefer composition over inheritance.** Inject small collaborators (a clock,
  a file reader, a transport function) as parameters or fields rather than
  building deep class hierarchies. Composition makes dependencies explicit and
  replaces complex mocking with simple test doubles.
- **Use `override` when inheritance is unavoidable.** With
  `"noImplicitOverride": true`, the compiler verifies that subclass methods
  actually override a base-class member.
