# Vocabulary

The terms this skill uses, each defined once.

- **Branded type:** a primitive tagged so values of different meaning cannot mix. _Avoid_: brand (names the tag, not the type).
- **Discriminated union:** a union whose members share a literal tag field. A result union is a kind of discriminated union. See also Exhaustiveness check.
- **Exhaustiveness check:** passing the leftover value to `never` so a new case fails to compile. See also Discriminated union. _Avoid_: never check.
- **Parse, don't validate:** preserve checked invariants in a stricter readonly type (from `unknown` at a trust boundary or from a looser internal type) instead of checking and discarding proof. _Avoid_: parsed boundary.
- **Trust boundary:** where untrusted input (arguments, environment, files, network) enters the program. Not a module's interface, which sits at a seam (codebase-design's term).
- **Type guard:** a function returning `value is T`, so the compiler narrows after a check. See also Assertion function.
- **Assertion function:** a function declared `asserts value is T` that throws unless the check passes, so the compiler narrows after the call. See also Type guard.
- **Type assertion:** `as` or `!`, telling the compiler to trust a type without a check. Not a test assertion.
- **Result union:** success and expected failure returned as one union value; a kind of discriminated union. _Avoid_: result type, discriminated result.
- **Volatile dependency:** input and output (files, network, processes), the clock, randomness or the environment, injected from one wiring point. test-design owns the full entry.
- **Gate:** a kind of fitness function that blocks a change: a compiler option or a lint rule. The options and rules are in [gates.md](gates.md).
