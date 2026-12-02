---
"skills": minor
---

Fallow 3.52.0 with its agent features. `bun run check` also fails when a fixed finding keeps its recorded hit, the commit hook (`.githooks/pre-commit`, set by `bun install`) runs `fallow audit --staged`, and Fallow refuses a weakened test or an added suppression. Recorded hits moved to `recorded-hits/`. `bun run doctor` warns when the `.fallow` cache is above 512 MB and names `bunx fallow audit-cache prune`. A nightly workflow reports the mutants that no test kills.
