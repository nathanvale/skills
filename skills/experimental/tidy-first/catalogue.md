# Catalogue

One row per tidying: trigger, then stop rule. Each is its own commit. The Fowler column gives the names reviewers and other skills use. Back to [SKILL.md](SKILL.md).

A stop rule that says a check applies points to [safety-checks.md](safety-checks.md): side-effect check is "Moving, merging or inlining", extraction check is "Extracting untested code", condition check is "Rewriting a condition", dispatch check is "Inlining a method".

| Tidying | Fowler name | Trigger | Stop rule |
|---|---|---|---|
| Guard clause | Replace Nested Conditional with Guard Clauses | Nesting wraps the rest of a function | Only when the whole remainder is inside the condition; otherwise extract first. Condition check applies |
| Dead code | Remove Dead Code | Unreachable branch, unused export, commented-out block | One clause, routine or file at a time; use Fallow. Fallow proves unused in this repository only; outside use needs usage evidence. A branch behind a runtime-read flag is behaviour; behind a constant `false`, a tidy |
| Rename | Rename Function, Variable, Field | A name misled you once you understood the code | Compiler-listed sites plus a text search. Exported or persisted names: add, migrate, remove |
| Normalize symmetries | Parameterize Function, Replace Loop with Pipeline | One idea written several ways | Only copies that must change together; never unify new code with older code. One kind of variation per commit |
| Specialize | (inverse of Parameterize Function) | Every caller passes the same literal for a parameter | Internal callers only, all in this commit |
| New interface, old implementation | Change Function Declaration (migration), Remove Flag Argument, Replace Constructor with Factory Function | Awkward call you need to make now | Thin pass-through only; migrate callers later; do not rewrite the body |
| Wrap | (Feathers: Wrap Method) | New step must run around an old function | Two commits: `refactor:` rename the old function and add a forwarder with the old name, then the behaviour |
| Reading order | Slide Statements | You met the key detail last | One reorder, no other tidy in the commit. Side-effect check applies |
| Cohesion order | Slide Statements, Move Function | The change touches scattered spots | Only if decoupling is not affordable now; place the touched spots together |
| Declare beside initialise | Slide Statements | Declaration far from first assignment | Respect data dependencies; pick the clearer layout |
| Explaining variable | Extract Variable, Split Variable | A hairy expression you just understood | Name the intent, not the mechanics. Side-effect check applies |
| Explaining constant | Extract Variable | Magic literal | Replace only literals with the same meaning; no `ONE` names |
| Explicit parameters | Replace Query with Parameter | Function reads inputs it was not given | Split gather from use; push the gather up one level at a time; see `typescript-design` for injection |
| Chunk statements | Split Loop (for loops) | One block doing two things | A blank line only; do not stay |
| Extract helper | Extract Function, Decompose Conditional | Block with a clear purpose and few ties | Name it by purpose; no hunting for other call sites. Untested code: extraction check applies. Extract, change, inline back is allowed for a two-line edit |
| Combine branches | Consolidate Conditional Expression | Adjacent `else if` branches with identical bodies | One chain only; keep parentheses round each condition. Condition check applies |
| One pile | Inline Function, Inline Class, Remove Middle Man | Over-split code you cannot follow | Inline only enough to see the shape; keep a helper that hides lower-level detail; keep good names as variables. Dispatch check applies |
| Name the fact | Introduce Assertion (compile-time form) | A non-obvious fact a comment would have carried | First rung that works: remove the fact, encode it in a type (exhaustive `never` check, `readonly`, brand), pin it in a test, name it. Lint refuses comments. A runtime check that can throw is behaviour |
| Canonical parameter order | | Same params in different orders across levels | Fix functions you touch; bulk pass only when most already agree |

Not tidyings, so separate tickets: new types, classes, parameter objects, commands, subclasses, superclasses, delegates, special-case objects; a variation point for a predicted need (single-implementation interface, strategy, options object, generic); adding or removing a cache; test-only hooks in production code (static setters, `resetForTesting`); changing a value to a reference or back; returning copies instead of shared data; adding validation; swapping an algorithm or library. These change data shape, identity or which code runs. They are design work; see `codebase-design`. An algorithm swap lands its tests as a separate commit first.
