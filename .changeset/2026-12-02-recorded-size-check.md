---
"skills": patch
---

The recorded size check now runs on the front-door CLI as `skills recorded-size check --base <revision>` (run by `bun run check:recorded-health-sizes` and CI), with structured refusals and repair hints. It replaces `scripts/check-recorded-health-sizes.ts` and `scripts/fallow-health-at-base-settings.ts` with the same behaviour.
