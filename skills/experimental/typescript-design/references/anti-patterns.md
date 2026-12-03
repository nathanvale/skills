# TypeScript Diff Anti-Patterns

Check every TypeScript diff against this list. For each hit, report the file,
line, rule, and direct replacement.

- **`any` (explicit or implicit).**
  - *Why it hurts:* turns off type checking for every downstream consumer.
  - *Replace with:* `unknown` plus a type guard or boundary parser, or a
    concrete generic constraint.
- **Non-null assertion (`value!`).**
  - *Why it hurts:* hides a possible `null` or `undefined` crash behind a
    compile-time promise the runtime does not check.
  - *Replace with:* an explicit guard (`if (value === undefined) { ... }`), a
    narrowed return type, or a helper that throws with context.
- **Unchecked index access (`items[0]`, `record[key]`).**
  - *Why it hurts:* assumes an element or own property exists; on untrusted
    records, `record[key]` can also return `Object.prototype` methods like
    `toString` or `constructor`.
  - *Replace with:* `noUncheckedIndexedAccess`, narrowing `undefined`, and
    `Object.hasOwn(record, key)` for dynamic keys on untrusted objects.
- **Boolean parameters (`createUser(name, true, false)`).**
  - *Why it hurts:* call sites are unreadable and easy to transpose when a
    second flag is added.
  - *Replace with:* a named options object or a discriminated union.
- **Stringly-typed identifiers and unbranded units (`wait(timeout: number)`).**
  - *Why it hurts:* raw `string` and `number` let callers swap identifiers or
    mix seconds with milliseconds without a compiler error.
  - *Replace with:* branded types constructed through a validating parser
    (such as `Milliseconds`, `Bound`, or `UserId`).
- **Unsafe `as` type assertions (and `as unknown as T`).**
  - *Why it hurts:* forces the compiler to accept an unverified shape, hiding
    runtime mismatches until production.
  - *Replace with:* a boundary parser, a type guard, or `satisfies` for
    compile-time shape checking without widening.
- **TypeScript `enum` instead of `as const` objects or literal unions.**
  - *Why it hurts:* `enum` emits non-standard runtime code, numeric enums are
    unsound (any number assigns to them), and enums fail under
    `erasableSyntaxOnly`.
  - *Replace with:* a string literal union or an `as const` object plus
    `(typeof OBJ)[keyof typeof OBJ]`.
- **Optional fields standing in for states (`{ loading?: boolean; data?: T; error?: E }`).**
  - *Why it hurts:* permits impossible combinations and forces defensive checks
    at every read site.
  - *Replace with:* a discriminated union with one variant per valid state and
    exhaustive `never` checking.
- **Untrusted `in` operator, double property reads, or swallowing read failures.**
  - *Why it hurts:* `in` matches prototype properties; reading a getter twice
    can see two different values; treating any read error as missing hides
    permission or corruption faults.
  - *Replace with:* `Object.hasOwn`, reading each property once into a local
    validated copy, and treating only `ENOENT` (or an explicit absence code) as
    missing.
- **Untyped `catch` assumptions and rejecting promises for expected failures.**
  - *Why it hurts:* `Promise<T>` cannot type rejections, and `catch (e)` can
    receive non-`Error` values.
  - *Replace with:* `Promise<Result<T, E>>` for expected async failures and
    narrowing `unknown` in `catch` blocks.
- **Default exports and internal barrel files (`index.ts`).**
  - *Why it hurts:* default exports allow inconsistent naming across imports;
    barrels hide dependency cycles, slow type checking, and load unrelated code.
  - *Replace with:* named exports and direct imports from the owning module.
