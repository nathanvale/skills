---
"skills": patch
---

The repository's own checks now run on the front-door CLI: `skills bundles check` (run by `bun run check:bundles`), `skills changesets gate` (run by `bun run check:changesets`) and `skills prune <package>` (run by `bun run prune`), each with structured refusals and repair hints. `skills prune pending` lists a prune that never finished. The package scripts keep their names, so nothing changes for callers.
