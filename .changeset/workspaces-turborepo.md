---
"skills": minor
---

Each skill or hook that ships code is now a private Bun workspace package beside its `SKILL.md`, built and tested by Turborepo 2.11.13 with a cache shared across git worktrees. Shipped skills and hooks behave as before; the coordinator reground hook now lives at `hooks/coordinator/reground/reground.sh`, and both hook wirings point there. To work on this repository, run `bun install --frozen-lockfile`, then `bun run check`; `bun run doctor` names the install command for the Turborepo skill if it is missing.
