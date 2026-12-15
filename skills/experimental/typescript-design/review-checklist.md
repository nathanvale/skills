# Review checklist

Each line is the review form of one decision under Decide in [SKILL.md](SKILL.md), in the same order. Name every line a finding or clean.

- `check.bare-unit-or-id` a bare `number` or `string` carrying a unit of measure or an identifier across a function, type or module boundary;
- `check.assertion-outside-constructor` `as` (other than `as const`, including `as const satisfies T`), `!` or `any` anywhere, a brand included;
- `check.skipped-narrowing` narrowing that skips a stronger form: discriminant switch, then `in`, then `typeof` or `instanceof`, then a type guard, and `as` never;
- `check.hand-written-guard` a hand-written property-by-property guard where the repository has a schema library;
- `check.unconstructive-type` a `!`, cast, "never happens" throw or weakened `| undefined` return type that a constructive input (`[T, ...T[]]`) would remove;
- `check.positional-parameters` three or more positional parameters, or two of one type, outside a hot path;
- `check.unknown-rechecked` an already-established invariant checked again after its parser, or unparsed input used before parsing (staged passes adding new invariants are fine);
- `check.proof-discarding-validator` a checking or `validate*` function returning `void`, `Promise<void>` or a plain `boolean` instead of narrowing or returning a refined type;
- `check.annotated-any-call` an annotation on an `any`-returning call such as `JSON.parse`;
- `check.weak-guard` a type guard or assertion function that checks less than it claims;
- `check.parsed-spread` a parsed value spread whole;
- `check.thrown-expected-failure` a thrown error for an expected failure;
- `check.state-without-tag` a state carried by anything but a tag: an optional or `| undefined` field, a sentinel such as `""` or `-1`, or a boolean;
- `check.enum` an `enum`;
- `check.undeclared-return` a function, exported or internal, whose result crosses a module or trust boundary with no declared return type;
- `check.direct-volatile-read` a volatile dependency read directly inside logic;
- `check.comment-needed-type` a type that needs a comment to be understood;
- `check.default-export-or-barrel` a default export or an internal barrel;
- `check.missing-gate` a decision enforced by hand whose gate in [gates.md](gates.md) the repository lacks.
