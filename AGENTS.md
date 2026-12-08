# Repository commands

Use the existing repository CLI at `packages/skills-cli/src/cli.ts`. Add commands through `packages/skills-cli/src/commands.ts`.
Keep domain implementation in separate files and preserve one public application CLI.

Check command: `bun run check`
The whole gate: `bun run check`. Types only: `bun check` (Bun's own type checker, agent-friendly output).
Fresh worktree: `bun install --frozen-lockfile && bun run setup`
Build and test through Turborepo: `bun run tasks build test` (add `--filter=@repo/<package>` or `--affected`; failures name each task and its log file)
Quick test loop (stops after 3 failures): `bun run test:quick` in a package folder; full runs (`bun run check`, CI) never bail
Test output: passing test bodies print nothing, not even their `console.log` (hooks still print); coverage goes to `<package>/.coverage/lcov.info`; CI uploads each package's JUnit report as the `test-results` artifact (`gh run download <run> -n test-results`)
Ask what a change would rerun, with reasons, without running it: `bunx turbo query affected --tasks build test --exit-code` (exit 1: some task is affected; 0: none)
List packages, their paths and tasks: `bunx turbo ls --output=json`
Did my change add code problems? `bunx fallow audit --format json --quiet --explain` (changed files, new findings only; the commit hook runs it on the staged tree against its merge base with `origin/main`, so a merge of main is not blamed for main's lines, and `bun run check` and CI keep the full root-wide run)
Before adding a file: `bunx fallow guard --format json --quiet <path>` (the architecture zones and rules that apply to it)
Package-level view of a change: `bunx fallow --changed-workspaces origin/main --format json --quiet` (fallow stays one root-wide step in `bun run check`, because a per-package run misses cross-package imports)
Opening a pull request: run `bunx fallow decision-surface --base origin/main --format json --quiet` and write its questions under a "Decisions in this change" section of the body
Fallow recorded hits live in `recorded-hits/`; `bun run check` fails when a fixed finding keeps its entry (repair: `bunx fallow baselines prune`), and CI fails a pull request that adds an entry
Build portable skill CLIs and bundles: `bun run build:bundles`
Prune one package with its runtime dependencies only: `bun run prune @repo/<package> --out-dir=<dir>` (the out-dir must be new or empty; it turns `affectedUsingTaskInputs` off for the prune, which otherwise keeps the build and test tooling)
Package `AGENTS.md` facts: `bun run agents:sync` rewrites the generated package-facts block from `package.json` and `turbo.json`; `bun run agents:check` refuses a stale one. Hand-write at most five gotcha lines outside the block.
Shared skill text (owned copies, the Review steps and the Steer done line in test-design, typescript-design, node-design, bun-design and swift-design): edit its source in `skills/marked-blocks/`, then `bun run blocks:sync`; `bun run blocks:check` (in `bun run check`) refuses a copy that drifted.
Stop gate: the Claude Code Stop hook in `.claude/settings.json` runs `skills stop-gate` (`turbo run build test --affected`); it blocks a stop while tasks fail and steps aside after three blocked stops in a row.
Unfinished changes from `prune`, `stop-gate` or `agents sync`: `bun run start -- pending`
Smoke: `bun run start -- --help`
Why a package is installed: `bun why <package> --top`.
Turborepo: read the `nathanvale-skills-vendored:turborepo` skill, then the bundled docs at `node_modules/turbo/docs/README.md`, before changing `turbo.json`, a package script or CI; `turbo docs "<question>"` searches the live docs.
Source packet: `https://github.com/nathanvale/skills`

## Lint, Markdown and format

Lint output: `bun run lint` prints one line per finding (`path:line rule message (docs url)`) and nothing on a pass; each custom rule's page is in `config/rule-docs/`; `bunx eslint . -f stylish` gives the long view
Apply safe lint fixes: `bunx eslint . --fix --fix-type layout,suggestion` (never `problem` fixes); preview with `--fix-dry-run -f json`
Lint is slow: `TIMING=1 bunx eslint .` (or `--stats -f json`); the first type-aware rule always looks slowest, so time rules one at a time; never part of a normal run
Lint suppressions live only in `recorded-hits/eslint-suppressions.json` (inline config is off): add with `--suppress-rule <id>` when a new rule lands, shrink with `--prune-suppressions`; CI refuses a raised count
Read YAML, TOML and JSONC with `Bun.YAML`, `Bun.TOML` or `Bun.JSONC`; lint refuses `yaml`, `js-yaml`, `smol-toml`, `@iarna/toml`, `toml`, `jsonc-parser`, `json5` and `strip-json-comments`
No ESLint cache: type-aware rules read other files, so a cached pass can be stale; Turborepo's hash is the only skip
Markdown: `bun run lint:md`; fix with `bun run lint:md:fix` (rumdl replaces an em or en dash with a hyphen; a code fence with no language stays yours to name)
Format: `bun run format:check` is the gate; `bun run format:changed` formats what differs from `main` in an agent loop; the commit hook formats staged files

## Naming

While designing, run `domain-modeling`: it finds the terms and records them in `GLOSSARY.md`.
To structure or audit the glossary (one preferred term per concept, synonyms on _Avoid_), run `taxonomy-design`.
Name files, folders and symbols with glossary terms.

## Kernel skills (authoring, debugging, observability, and CLI proof)

`agent-cli-kernel` ships two full skills inside `node_modules/agent-cli-kernel/skills/`, pointed to from `.agents/skills/` (verified by `tests/pointer-skills.test.ts`):

- **Authoring commands & stations:** read [`.agents/skills/agent-cli-kernel/SKILL.md`](.agents/skills/agent-cli-kernel/SKILL.md) -> `node_modules/agent-cli-kernel/skills/agent-cli-kernel/SKILL.md` before changing `packages/skills-cli/src/` or a skill package's `src/`.
- **Debugging, diagnosing, observability, and end-to-end CLI proof:** read [`.agents/skills/verify-cli/SKILL.md`](.agents/skills/verify-cli/SKILL.md) -> `node_modules/agent-cli-kernel/skills/verify-cli/SKILL.md` before claiming any CLI change works or when troubleshooting a failing run. Run the external verifier against both the front-door CLI and any portable skill bundle:
  - `bun node_modules/agent-cli-kernel/skills/verify-cli/verify.ts ready packages/skills-cli/src/cli.ts`
  - `bun node_modules/agent-cli-kernel/skills/verify-cli/verify.ts sweep packages/skills-cli/src/cli.ts`
  - `bun node_modules/agent-cli-kernel/skills/verify-cli/verify.ts ready skills/engineering/hello-world/dist/cli.mjs`
  - `bun node_modules/agent-cli-kernel/skills/verify-cli/verify.ts sweep skills/engineering/hello-world/dist/cli.mjs`

## Skills layout

Skills live in bucket folders under `skills/`:

- `engineering/`: daily engineering and repository hardening skills (promoted)
- `experimental/`: skills that load but are not yet stable
- `productivity/`: daily workflow skills (promoted)
- `in-progress/`: beta skills (not promoted)

Every skill in `engineering/`, `experimental/`, or `productivity/` must appear in `.claude-plugin/plugin.json`, `plugin.json`, `package.json` `pi.skills`, `README.md`, and its bucket `README.md`.

Skill-home placement and typed-only markers follow `agent-engineering` ADR 0003 (`docs/adr/0003-where-a-skill-lives.md`).

Repository-local verifier: read [`.agents/skills/verify-delivery-slice/SKILL.md`](.agents/skills/verify-delivery-slice/SKILL.md) (linked at `.claude/skills/verify-delivery-slice`) when changing or qualifying `skills/experimental/delivery-slice`.

## Portable kernel skill CLIs

A skill or hook that ships code is a private workspace package beside its `SKILL.md`: `src/`, `tests/`, a committed `dist/` bundle and a `package.json` named `@repo/<skill folder>` (hooks: `@repo/<bucket folder>-<hook folder>`). Its `build` script is `bundle src/main.ts dist/<name>.mjs` (`@repo/bundler`), its `test` script is `test-run tests` (`@repo/test-support`), and both stay devDependencies. Internal code lives in `packages/`. `bun run check:bundles` (`skills bundles check`) proves every committed bundle matches a fresh build. Add each new entry to `.fallowrc.json` `"entry"` and each new `src/` folder to `kernelLint` in `eslint.config.mjs`.

- **Single-file stateless skill CLI:** keeps its contract in its package's `src/<skill>.ts`, exports it through the package's `"."` entry, and registers it on the front-door CLI in `packages/skills-cli/src/commands.ts`.
- **Multi-module or stateful standalone skill CLI (uses `state` or `programs` add-ons):** keeps its modules under its package's `src/` (pure domain rules in `src/<area>/rules.ts`), exports a `{ contract, setup }` runtime factory from `src/cli.ts`, and stays off the front-door CLI. Verify standalone bundles directly with `verify-cli` (`ready`, `sweep`, and `drive`).

## Comments

Lint refuses a comment in code, so say it in a name, a type or a test title.
Anything run by name is a `skills` command in `packages/skills-cli`; `scripts/` holds only glue of at most 20 lines that calls one, and lint refuses an exit code, a throw or logic there ([`scripts-are-glue`](config/rule-docs/scripts-are-glue.md)).
A comment that opens with `Platform:` or `Interface:` makes a claim that a reviewer checks. It is not a way to keep a comment.

The lint rule files in `config/` are the template's. Change a lint rule in the template, not here.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": true` in the root `turbo.json` or `turbo.jsonc` to opt in; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
