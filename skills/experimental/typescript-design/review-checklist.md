# Review checklist

Each line is the review form of one decision under Decide in [SKILL.md](SKILL.md), in the same order. Name every line a finding or clean.

- `check.bare-unit-or-id` a bare `number` or `string` carrying a unit of measure or an identifier across a function, type or module boundary;
- `check.assertion-outside-constructor` `as`, `!` or `any` outside a brand constructor;
- `check.unknown-rechecked` `unknown` checked again after its trust boundary, or used before parsing;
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
