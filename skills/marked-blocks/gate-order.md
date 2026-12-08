Choose each gate from the cheapest tool that already owns the check, in this order:

1. **Compiler:** types and compiler options.
2. **Fallow:** anything the import graph decides. Use `rulePacks` (`fallow/policy-violation`) for banned imports, calls or exports, `boundaries` (`fallow/boundary-violation`) for layer or zone rules, and built-in checks for import cycles, unused exports, files and dependencies, duplication and complexity.
3. **`turbo boundaries`:** imports between workspace packages.
4. **Lint:** type-aware lint checks that the compiler and fallow cannot own (such as floating promises, misused promises and unsafe `any`), and one-file syntax shapes that none of the above can see.
5. **Test:** runtime behaviour.

Never write a lint rule for what the compiler or fallow already holds. For example, a banned module import belongs in a fallow rule pack or boundary, not `no-restricted-imports`.
