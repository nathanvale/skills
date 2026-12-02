---
"skills": patch
---

Two of the repository's own checks now run on the front-door CLI: `skills bundles check` (run by `bun run check:bundles`) and `skills changesets gate` (run by `bun run check:changesets`), each with structured refusals and repair hints. The package scripts keep their names, so nothing changes for callers.
