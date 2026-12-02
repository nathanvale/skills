---
"skills": patch
---

The repository's own tools now run on the front-door CLI: `skills tasks run` (run by `bun run tasks`), `skills prune` (run by `bun run prune`), `skills setup` (run by `bun run setup`), `skills agents check` and `skills agents sync` (run by `bun run agents:check` and `bun run agents:sync`), a Claude Code Stop hook `skills stop-gate`, and `skills pending`. Each has JSON output, help and refusals that end with a repair. The doctor now warns inside an agent session that lacks `AGENT=1` or `NO_COLOR=1`. `bun run prune` now refuses an out-dir that already holds files.
