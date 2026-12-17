# Engineering skills

Daily code and repository hardening skills shipped in the plugin.

## User-invoked

- **[ci-reproduce](./ci-reproduce/SKILL.md)**: Diagnose failing CI builds, tests or deployments when local checks pass, build inputs differ, or remote logs are unavailable. Reproduce the failing stage and verify the correction in CI.
- **[frontmatter-design](./frontmatter-design/SKILL.md)**: Design, extend or audit front matter for Markdown notes in a wiki, vault or docs site.
- **[hello-world](./hello-world/SKILL.md)**: Portable reference skill backed by a bundled agent-cli-kernel CLI that runs with zero node_modules.
- **[skills-retro](./skills-retro/SKILL.md)**: Look back over the use records that test-design, typescript-design and node-design wrote: what went wrong, what repeats in one skill and across skills, and which rules the skills lack.
- **[weekly-hardening](./weekly-hardening/SKILL.md)**: Weekly 7-day determinism pass turning recent mistakes, CI flakes, suppressions, and loop friction into verified structural gates (0 to 3 PRs, or a dry-run report).
- **[xdg](./xdg/SKILL.md)**: XDG Base Directory v0.8 rules for CLI config, data, state, cache, and runtime directories. Use when placing tool files under $XDG_*_HOME or $XDG_RUNTIME_DIR, naming app or suite subdirectories, creating 0700 directories, or resolving XDG env vars and relative paths.

## Model-invoked

- **[codebase-design](./codebase-design/SKILL.md)**: Shared vocabulary for designing deep modules: Matt Pocock's codebase-design text with rule ids and use recording.
- **[knowledge-base](./knowledge-base/SKILL.md)**: Use first, before reading code, grepping or calling gh, whenever you need context on one of Nathan's repositories, such as how it works or is organised, its architecture, conventions or one subsystem, onboarding to it, or planning or reviewing a change in modules you have not read. Reads Greptile's per-repository knowledge base through the Greptile MCP tools.
- **[taxonomy-design](./taxonomy-design/SKILL.md)**: Structure a glossary's vocabulary. Use when creating, renaming, auditing, or extending a glossary, or comparing naming metaphors.
- **[test-design](./test-design/SKILL.md)**: Design or change tests, fixtures, test doubles or harnesses, or review existing tests. Use before editing any repository test artifact, or when asked to review test design.
