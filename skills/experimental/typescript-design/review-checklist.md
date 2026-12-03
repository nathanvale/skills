# Review checklist

Each line is the review form of one decision under Decide in [SKILL.md](SKILL.md), in the same order. Name every line a finding or clean.

- a bare `number` or `string` carrying a unit of measure or an identifier across a function, type or module boundary;
- `as` (other than `as const`, including `as const satisfies T`), `!` or `any` anywhere, a brand included;
- narrowing that skips a stronger form: discriminant switch, then `in`, then `typeof` or `instanceof`, then a type guard, and `as` never;
- a hand-written property-by-property guard where the repository has a schema library;
- a `!`, cast or "never happens" throw that a constructive type (`[T, ...T[]]`) would remove;
- three or more positional parameters, or two of one type, outside a hot path;
- `unknown` checked again after its trust boundary, or used before parsing;
- an annotation on an `any`-returning call such as `JSON.parse`;
- a type guard or assertion function that checks less than it claims;
- a parsed value spread whole;
- a thrown error for an expected failure;
- a state carried by anything but a tag: an optional or `| undefined` field, a sentinel such as `""` or `-1`, or a boolean;
- an `enum`;
- a function, exported or internal, whose result crosses a module or trust boundary with no declared return type;
- a volatile dependency read directly inside logic;
- a type that needs a comment to be understood;
- a default export or an internal barrel;
- a decision enforced by hand whose gate in [gates.md](gates.md) the repository lacks.
