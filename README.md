# `nathanvale/skills`

Agent skills and a coordinator hook, shipped as one plugin for Claude Code, Codex and Antigravity. Other agents can add the skills with `skills.sh`.

## Install the plugin

### Claude Code

```sh
claude plugin marketplace add nathanvale/skills
claude plugin install nathanvale-skills@nathanvale
```

### Antigravity

Install the plugin from a local checkout of this repository:

```sh
agy plugin install /path/to/skills
```

### Codex

```sh
codex plugin marketplace add nathanvale/skills
codex plugin add nathanvale-skills@nathanvale
```

### Any other agent (`skills.sh`)

```sh
npx skills@latest add nathanvale/skills
```

## Skills

### Engineering

#### User-invoked

- **[ci-reproduce](./skills/engineering/ci-reproduce/SKILL.md)**: Diagnose failing CI builds, tests or deployments when local checks pass, build inputs differ, or remote logs are unavailable. Reproduce the failing stage and verify the correction in CI.
- **[frontmatter-design](./skills/engineering/frontmatter-design/SKILL.md)**: Design, extend or audit front matter for Markdown notes in a wiki, vault or docs site.
- **[hello-world](./skills/engineering/hello-world/SKILL.md)**: Portable reference skill backed by a bundled agent-cli-kernel CLI that runs with zero node_modules.
- **[skills-retro](./skills/engineering/skills-retro/SKILL.md)**: Look back over the use records that test-design, typescript-design and node-design wrote: what went wrong, what repeats in one skill and across skills, and which rules the skills lack.
- **[weekly-hardening](./skills/engineering/weekly-hardening/SKILL.md)**: Weekly 7-day determinism pass turning recent mistakes, CI flakes, suppressions, and loop friction into verified structural gates (0 to 3 PRs, or a dry-run report).
- **[xdg](./skills/engineering/xdg/SKILL.md)**: XDG Base Directory v0.8 rules for CLI config, data, state, cache, and runtime directories. Use when placing tool files under $XDG_*_HOME or $XDG_RUNTIME_DIR, naming app or suite subdirectories, creating 0700 directories, or resolving XDG env vars and relative paths.

#### Model-invoked

- **[codebase-design](./skills/engineering/codebase-design/SKILL.md)**: Shared vocabulary for designing deep modules: Matt Pocock's codebase-design text with rule ids and use recording.
- **[knowledge-base](./skills/engineering/knowledge-base/SKILL.md)**: Use first, before reading code, grepping or calling gh, whenever you need context on one of Nathan's repositories, such as how it works or is organised, its architecture, conventions or one subsystem, onboarding to it, or planning or reviewing a change in modules you have not read. Reads Greptile's per-repository knowledge base through the Greptile MCP tools.
- **[taxonomy-design](./skills/engineering/taxonomy-design/SKILL.md)**: Structure a glossary's vocabulary. Use when creating, renaming, auditing, or extending a glossary, or comparing naming metaphors.
- **[test-design](./skills/engineering/test-design/SKILL.md)**: Design or change tests, fixtures, test doubles or harnesses, or review existing tests. Use before editing any repository test artifact, or when asked to review test design.

### Productivity

#### User-invoked

- **[cv-tailor](./skills/productivity/cv-tailor/SKILL.md)**: Tailor a CV to one job ad from confirmed evidence and prove it with parse, recruiter-search, and blind reader tests through the cv-tailor CLI.
- **[imessage-reader](./skills/productivity/imessage-reader/SKILL.md)**: Read, search, watch, or explicitly send Apple Messages on macOS through imsg when the user names iMessage, SMS, Messages.app, or Mac message history.
- **[product-naming](./skills/productivity/product-naming/SKILL.md)**: Name a developer product from real repo ADRs with 4 semantic fields, automated registry/GitHub/PATH/RDAP knockout screening, and in-situ finalists.

#### Model-invoked

- **[atuin-history](./skills/productivity/atuin-history/SKILL.md)**: Read recent or matching local shell history from Atuin as redacted command shapes through the bundled `atuin-history` CLI (`bun --no-env-file skills/productivity/atuin-history/dist/cli.mjs`).
- **[linear-intake](./skills/productivity/linear-intake/SKILL.md)**: Capture a sourced idea in a Linear project's Triage, or triage existing intake into research, decisions or deferred work. Use when asked to save an idea to Linear or review its intake. Execution and tracker migration need separate scope.
- **[remctl-setup](./skills/productivity/remctl-setup/SKILL.md)**: Install, verify, connect, or upgrade RemCTL for Apple Reminders on macOS using the bundled `remctl-setup` doctor CLI and guided attended steps.

### Experimental

Experimental skills that load with the plugin but are not yet stable.

#### Model-invoked

- **[bun-design](./skills/experimental/bun-design/SKILL.md)**: Write, change or review Bun-native TypeScript: Bun.spawn, Bun Shell ($), Bun.file and Bun.write, Web Workers, bun:test, bunfig.toml, bun build and Bun upgrades; prefer a lint or test gate over prose, and teach when asked.
- **[code-review](./skills/experimental/code-review/SKILL.md)**: Two-axis review (Spec and Standards) whose Standards axis also runs the review checklist of every design skill the diff touches. Use to review a branch, a pull request or work in progress against its ticket, spec and coding standards.
- **[delivery-slice](./skills/experimental/delivery-slice/SKILL.md)**: Turn an accepted Wayfinder branch outcome into a reviewable spec draft and dependency-linked vertical-slice ticket drafts using to-spec and to-tickets. Use after a bounded outcome is agreed; unresolved planning belongs with Wayfinder.
- **[node-design](./skills/experimental/node-design/SKILL.md)**: Write, change or review Node-style TypeScript on Node or Bun: apply the runtime and architecture decisions agents skip by default (streams, backpressure, cancellation, child processes, shutdown, async control flow), prefer a lint or test gate over prose, and teach the ideas to a person who asks.
- **[perceived-performance](./skills/experimental/perceived-performance/SKILL.md)**: Make a server-rendered web front end feel instant (TanStack Start, React or Redact with Suspense, TanStack Query): flashes on load or Back, slow taps or navigation, late press feedback, page jumps, slow mutations, bursty streamed replies. Measure first, set a budget, prove with frames and Lighthouse.
- **[swift-design](./skills/experimental/swift-design/SKILL.md)**: Write, change or review Swift for macOS apps and CLIs: Accessibility observers, CGEventTap, hotkeys, permissions, SMAppService login items, Developer ID signing and notarisation, Swift 6 concurrency, SwiftPM and Swift Testing; prefer a compiler, lint or test gate over prose, and teach when asked.
- **[test-runner](./skills/experimental/test-runner/SKILL.md)**: Run Bun tests: pass/fail gates, coverage, repair of failures in files you are editing, and triage of broader suite failures. Also proves and benchmarks the runner itself.
- **[typescript-design](./skills/experimental/typescript-design/SKILL.md)**: Design, write, change or review TypeScript: apply the design decisions agents skip by default (brands, parsing at trust boundaries, result unions, unions over flags), prefer a compiler or lint gate over a decision kept in prose, and teach the ideas to a person who asks.

## Hooks

### Coordinator reground (Claude Code and Antigravity)

After a coordinator session compacts its context, the plugin puts a short reground note back into that session. The note tells the coordinator to reread its standing orders and its unit state before any gated act. The hook stays silent for subagents and for every session that is not on the coordinator roster.

Both platforms run the same shell wrapper, `hooks/coordinator/reground/reground.sh`, with the same roster, state folder and wording:

- **Claude Code** loads `hooks/claude/hooks.json`. The hook runs on `SessionStart` with the `compact` matcher and returns `hookSpecificOutput.additionalContext`.
- **Antigravity** loads the root `hooks.json` (key `coordinator-compaction-reground`). The hook runs on `PreInvocation`. For a rostered conversation, it reads `transcriptPath` from its saved byte offset and looks for new completed `CHECKPOINT` steps. It injects `injectSteps[0].systemMessage.systemMessage` once per compaction and saves its cursor in `<state folder>/compaction-cursors/<conversationId>`. A conversation that is not on the roster gets `{}`, and the hook creates no `compaction-cursors/` folder for it. If `/rewind` cuts or rewrites a transcript, the `prefixSha256` check resets the cursor without a second injection, and the hook fires again on the next `CHECKPOINT`.

The hook reads one state folder, the first that applies:

- `COORDINATION_STATE_DIR`, when it is an absolute path of at most 256 characters with no control characters. Any other value makes the hook stay silent.
- `$XDG_STATE_HOME/my-agent-dojo/agent-coordination`, when `XDG_STATE_HOME` is an absolute path.
- `$HOME/.local/state/my-agent-dojo/agent-coordination`.

The roster is the `coordinator-roster` folder inside the state folder. Each roster entry is a file named by a session ID or conversation ID. Its first line is the coordinator's folder name in the state folder: lowercase letters, digits and hyphens, at most 64 characters. Any other first line gets the note without a folder name.

Claude Code and Antigravity pass their own environment to the hook. Set `COORDINATION_STATE_DIR` in the environment that the tool starts with. A project's `.env` file does not reach the hook.

To register a coordinator, run these commands in its own shell. Replace `example-coordinator` with its folder name:

```sh
session_id="${CLAUDE_CODE_SESSION_ID:-${ANTIGRAVITY_CONVERSATION_ID:?}}"
roster="${COORDINATION_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/my-agent-dojo/agent-coordination}/coordinator-roster"
mkdir -p "$roster" && printf '%s\n' example-coordinator > "$roster/$session_id"
```

To remove it, run:

```sh
session_id="${CLAUDE_CODE_SESSION_ID:-${ANTIGRAVITY_CONVERSATION_ID:?}}"
state="${COORDINATION_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/my-agent-dojo/agent-coordination}"
rm -f "$state/coordinator-roster/$session_id" "$state/compaction-cursors/$session_id"
```

The hook needs `bun` on `PATH`. Without `bun`, the hook does nothing. The hook looks up `bun` from inside the plugin's own folder, so a `bun` in the session's project folder never runs.

## Work on this repository

You need Bun 1.4.5, the version in `devEngines.packageManager`.

1. Install the dependencies:

   ```sh
   bun install --frozen-lockfile
   ```

2. Check that your agent has the Turborepo skill. If the check refuses, run the command it prints, then run it again:

   ```sh
   bun run doctor
   ```

3. Run every check:

   ```sh
   bun run check
   ```

Each skill or hook that ships code is a private Bun workspace package named `@repo/<folder>`. Its source, tests and committed `dist/` bundle sit beside its `SKILL.md`. Shared code lives in `packages/`. Turborepo builds and tests the packages. It caches each passing task, and every git worktree of this repository shares that cache. Before you change `turbo.json`, a package script or CI, read the `turborepo` skill from `nathanvale-skills-vendored` and the docs in `node_modules/turbo/docs/README.md`.

| Task | Command |
| --- | --- |
| Build and test every package | `bun run tasks build test` |
| Build and test one package | `bun run tasks build test --filter=@repo/<package>` |
| Build and test what your branch changed | `bun run tasks build test --affected` |
| Rebuild the committed bundles | `bun run build:bundles` |
| Check that every committed bundle matches a fresh build | `bun run check:bundles` |
| Copy one package with its runtime dependencies only | `bun run prune @repo/<package> --out-dir=<folder>` |
| Get a fresh worktree ready | `bun install --frozen-lockfile && bun run setup` |
| Rewrite or check the package-facts block in package `AGENTS.md` files | `bun run agents:sync` / `bun run agents:check` |
| Rewrite or check the skills' shared text from `skills/marked-blocks/` | `bun run blocks:sync` / `bun run blocks:check` |
| Run the repository CLI | `bun run start -- <command>` |

`bun run tasks` runs `skills tasks run`. It shows only the turbo totals on success. After a failure, its one-line refusal names each failed package and task, the path of the log that holds the error, and the end of the errors-only output (`--json` carries the full list).

The repository CLI has these commands. Add `--json` for one machine-readable result:

- `list`: list every skill with its bucket and its bundle.
- `validate`: check each `SKILL.md` front matter against the plugin manifests.
- `floating-skill check`: exit 3 when a user-level skill folder holds a skill outside a plugin or repository (agent-engineering ADR 0003). `--home <path>` sets the home folder to scan.
- `floating-skill list`: return the full floating-skill report and exit 0.
- `doctor`: check that each supported agent has the vendored `turborepo` skill.
- `greet <name>`: run the `hello-world` reference command.
- `bundles check`: exit 3 when a committed bundle differs from a fresh `@repo/bundler` build, or is missing (run by `bun run check:bundles`). `--root <path>` checks another workspace.
- `changesets gate`: exit 3 when the branch changes a `package.json` or a package's `src/` and adds no changeset (run by `bun run check:changesets`). `--base <ref>` sets the ref to compare with (default `origin/main`).
- `setup`: run the doctor's checks, then `turbo run build test`, and print `Ready.`; a failure names the step and its repair (run by `bun run setup`).
- `tasks run <task> [task] [task]`: run Turborepo tasks quietly through the cache every worktree shares (run by `bun run tasks`). `--filter <value>` (repeatable), `--affected` and `--force` pass through to turbo.
- `prune <package> --out-dir <dir>`: write one workspace package and its runtime dependencies to a new or empty out-dir (run by `bun run prune`).
- `stop-gate`: the Claude Code Stop hook (`scripts/stop-gate.sh`, registered in `.claude/settings.json`). It runs `turbo run build test --affected`, exits 2 through the hook while tasks fail, and steps aside after three blocked stops in a row.
- `agents check` and `agents sync`: check or rewrite the generated package-facts block in each workspace package `AGENTS.md` (run by `bun run agents:check` and `bun run agents:sync`, and by the pre-commit hook in `.githooks/`, which runs `agents sync --stage` when a commit stages a `package.json` or `turbo.json`; `--stage` stages exactly the files it rewrote). Sync never creates a file and refuses a broken block.
- `blocks check` and `blocks sync`: check or rewrite each copy of shared skill text, a Marked block between `<!-- BEGIN:skills-blocks-<block> -->` and `<!-- END:skills-blocks-<block> -->`, from its source `skills/marked-blocks/<block>.md` (a block named `<source>@<place>` is one more copy of `<source>.md` in a file that carries it more than once); `skills/marked-blocks/copies.json` lists the files that carry each block (run by `bun run blocks:check`, which `bun run check` runs, and `bun run blocks:sync`). Sync never creates a file and refuses a missing or doubled marker.
- `pending`: list changes from `prune`, `stop-gate`, `agents sync` or `blocks sync` that started and never finished. State lives in `$SKILLS_STATE_HOME`, else `$XDG_STATE_HOME/nathanvale-skills/skills-cli`.
- `recorded-size check --base <revision>`: exit 3 when a function, file or eslint suppression count recorded in `recorded-hits/fallow-health.json` or `recorded-hits/eslint-suppressions.json` grows from base to head (default `HEAD`) without a new `approved` reason (run by `bun run check:recorded-health-sizes` and CI). Fallow measures both revisions under the base revision's settings. `--root <path>` and `--fallow <path>` check another checkout.

### Add a skill with a portable kernel CLI

Copy `skills/engineering/hello-world/` as your template. It is the smallest skill with a bundled CLI. Before you write a command, read the kernel's authoring skill at `node_modules/agent-cli-kernel/skills/agent-cli-kernel/SKILL.md`.

1. In `skills/<bucket>/<skill>/`, add a `package.json` named `@repo/<skill>` with `"private": true`.
2. In that file, set the `build` script to `bundle src/main.ts dist/cli.mjs` and the `test` script to `test-run tests`.
3. List `@repo/bundler` and `@repo/test-support` under `devDependencies`, and `agent-cli-kernel` under `dependencies` as `catalog:`.
4. Add a `bunfig.toml` that preloads `@repo/test-support/preload`.
5. Run `bun install`, without `--frozen-lockfile`, so Bun links the `bundle` and `test-run` commands and updates `bun.lock`.
6. Put the command and its contract in `src/`, with `src/main.ts` as the entry. Add `src/main.ts` to `"entry"` in `.fallowrc.json`. Export only what another file imports, and drop the `"exports"` field you copied from `hello-world` unless you register the command on the repository CLI. When Fallow refuses an export, `bun run --silent quality:fallow` names the file and the export.
7. Put at least one test in `tests/`. `test-run` only finds files named `*.test.ts`.
8. Run `bun run tasks build test --filter=@repo/<skill>`.
9. Add `SKILL.md`. If its front matter sets `disable-model-invocation: true`, also add `agents/openai.yaml` as `hello-world` does.
10. Register a promoted skill in each of these places:
    - `.claude-plugin/plugin.json` and `plugin.json`.
    - `pi.skills` in the root `package.json`.
    - A row in this README and in `skills/<bucket>/README.md`.
    - `packages/skills-cli/tests/support/promoted-catalog.ts`, and the skill counts in `packages/skills-cli/tests/skills.test.ts`.
    - `bundledPackageTasks` in `packages/repository-checks/tests/support/task-ids.ts`.
11. Run `bunx biome format --write <your files>`, then `bun run check`. `bun run start -- validate` names any manifest you missed.

To expose the command on the repository CLI, export it from the package's `"."` entry and register it in `packages/skills-cli/src/commands.ts`.
