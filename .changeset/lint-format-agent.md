---
"skills": minor
---

Lint, Markdown and format output for agents. `bun run lint` prints one line per finding with the rule's docs page (every custom rule now has one in `config/rule-docs/`), runs with `--concurrency auto` and no ESLint cache, and refuses YAML, TOML and JSONC parser packages in favour of Bun's built-in readers, reads bulk suppressions from `recorded-hits/eslint-suppressions.json`, which CI refuses to grow. rumdl lints all Markdown through agent-gates' docs config (`bun run lint:md`, `bun run lint:md:fix`). Biome prints concise output, formats YAML explicitly, adds `format:changed`, and the commit hook formats staged files. `bun run doctor` names the slow-lint route.
