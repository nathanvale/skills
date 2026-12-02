# `nathanvale/skills`

Reusable agent skills built on `bun-typescript-template` and `agent-cli-kernel`.

- **Front-door CLI:** one `agent-cli-kernel` application CLI (`packages/skills-cli/src/cli.ts`, run with `bun run start`) for listing, validating, and running skill commands.
- **Nested `skills/` buckets:** Matt Pocock-style category folders (`skills/engineering/`, `skills/experimental/`, `skills/productivity/`, `skills/in-progress/`) with `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, and root `plugin.json`.
- **Portable kernel-backed skills:** skills that need deterministic execution are private Bun workspace packages: source, tests and a zero-`node_modules`, cross-platform `dist/cli.mjs` bundle sit beside the skill's `SKILL.md`. Turborepo builds and tests them (`bun run tasks build test`) and caches what passed across git worktrees.

## Quick start

```sh
bun install --frozen-lockfile
bun run start -- --help
bun run start -- list
bun run start -- validate
bun run start -- floating-skill check
bun run start -- floating-skill list
bun run start -- greet World
bun run start -- bundles check
bun run start -- changesets gate
bun run start -- prune @repo/hello-world --out-dir=/tmp/pruned
bun run start -- prune pending
bun run check
```

`bun run start -- floating-skill check` checks user-level skill folders for floating skills per agent-engineering ADR 0003 and exits 3 when any exist (`--home <path>` overrides the home directory); `bun run start -- floating-skill list` returns the full report as typed data and exits 0.

## Installation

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

**User-invoked**

- **[hello-world](./skills/engineering/hello-world/SKILL.md)**: Portable reference skill backed by a bundled `agent-cli-kernel` CLI (`dist/cli.mjs`) that runs with zero `node_modules`.
- **[weekly-hardening](./skills/engineering/weekly-hardening/SKILL.md)**: Weekly 7-day determinism pass turning recent mistakes, CI flakes, suppressions, and loop friction into verified structural gates.

**Model-invoked**

- **[ci-reproduce](./skills/engineering/ci-reproduce/SKILL.md)**: Diagnose failing CI builds, tests or deployments when local checks pass, build inputs differ, or remote logs are unavailable. Reproduce the failing stage and verify the correction in CI.
- **[frontmatter-design](./skills/engineering/frontmatter-design/SKILL.md)**: Design, extend or audit front matter for Markdown notes in a wiki, vault or docs site.
- **[taxonomy-design](./skills/engineering/taxonomy-design/SKILL.md)**: Structure glossary vocabulary, audit terms across contexts, and compare naming metaphors alongside domain-modeling.
- **[test-design](./skills/engineering/test-design/SKILL.md)**: Design or change tests, fixtures, mocks, snapshots, helpers, or harnesses; audit test-writing anti-patterns; select a proportional brief or read-only verdict.
- **[xdg](./skills/engineering/xdg/SKILL.md)**: XDG Base Directory v0.8 rules for CLI config, data, state, cache, and runtime directories.

### Productivity

**Model-invoked**

- **[cv-tailor](./skills/productivity/cv-tailor/SKILL.md)**: Tailor a candidate's CV to one job ad from confirmed evidence and prove it with parse, recruiter-search, and blind reader tests through the bundled `cv-tailor` CLI.
- **[imessage-reader](./skills/productivity/imessage-reader/SKILL.md)**: Read, search, watch, or explicitly send Apple Messages on macOS through imsg when the user names iMessage, SMS, Messages.app, or Mac message history.
- **[linear-intake](./skills/productivity/linear-intake/SKILL.md)**: Capture a sourced idea in a Linear project's Triage, or triage existing intake into research, decisions or deferred work.

### Experimental

Experimental skills that load with the plugin but are not yet stable.

**Model-invoked**

- **[delivery-slice](./skills/experimental/delivery-slice/SKILL.md)**: Turn an accepted Wayfinder branch outcome into a reviewable spec draft and dependency-linked vertical-slice ticket drafts using to-spec and to-tickets. Use after a bounded outcome is agreed; unresolved planning belongs with Wayfinder.
- **[test-runner](./skills/experimental/test-runner/SKILL.md)**: Run Bun tests: pass/fail gates, coverage, repair of failures in files you are editing, and triage of broader suite failures. Also proves and benchmarks the runner itself.

## Hooks

### Coordinator reground (Claude Code and Antigravity)

After a coordinator session compacts its context, this plugin puts a short reground note back into that session's context. The note tells the coordinator to reread its standing orders and its unit state in the state folder before any gated act. The hook stays silent for every session that is not on the coordinator roster, and for subagents.

Both platforms share the same coordinator roster, state folder, shell wrapper (`hooks/coordinator/reground/reground.sh`), and reground wording:

- **Claude Code** loads `hooks/claude/hooks.json`, which runs on `SessionStart` (`compact`) and returns `hookSpecificOutput.additionalContext`.
- **Antigravity** loads root `hooks.json` (`coordinator-compaction-reground`), which runs on `PreInvocation`. For rostered conversations, the hook scans `transcriptPath` from its saved byte offset for new completed `CHECKPOINT` steps. It injects `injectSteps[0].systemMessage.systemMessage` once per compaction and saves the compaction cursor in `<state folder>/compaction-cursors/<conversationId>`. Non-rostered conversations exit with `{}` and never create `compaction-cursors/`. If `/rewind` truncates or rewrites a transcript, the `prefixSha256` continuity hash mismatch resets the cursor without a repeat injection and fires again on the next `CHECKPOINT`.

The hook reads one state folder:

- `COORDINATION_STATE_DIR`, when it is set to an absolute path of at most 256 characters with no control characters. A relative, longer, or control-character value makes the hook stay silent.
- Otherwise, `$XDG_STATE_HOME/my-agent-dojo/agent-coordination`, when `XDG_STATE_HOME` is an absolute path.
- Otherwise, `$HOME/.local/state/my-agent-dojo/agent-coordination`.

The roster is the `coordinator-roster` folder inside the state folder. Each roster entry is a file named by a session id or conversation id. Its first line is the coordinator's folder name in the state folder: lowercase letters, digits, and hyphens, up to 64 characters. Any other first line gets a note without the folder name.

Claude Code and Antigravity pass their own environment to the hook. Set `COORDINATION_STATE_DIR` in the environment that the tool starts with, not in a project's `.env` file.

To register a coordinator, run these commands from its own shell. Replace `example-coordinator` with its folder name:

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

The hook needs `bun` on `PATH`. Without it, the hook does nothing. The hook looks up `bun` from inside the plugin's own folder, so a `bun` in the session's project folder never runs.

## Adding a skill with a portable kernel CLI

1. Make `skills/<bucket>/<skill>/` a workspace package: a `package.json` named `@repo/<skill>` with `"private": true`, `build` set to `bundle src/main.ts dist/cli.mjs`, `test` set to `test-run tests`, and `@repo/bundler` and `@repo/test-support` as devDependencies; plus a `bunfig.toml` preloading `@repo/test-support/preload`.
2. Put the command and contract in its `src/`, add `src/main.ts` to `.fallowrc.json` `"entry"`, and run `bun run tasks build test --filter=@repo/<skill>`. To expose it on the front-door CLI, export it from the package's `"."` entry and register it in `packages/skills-cli/src/commands.ts`.
3. Add `skills/<bucket>/<skill>/SKILL.md`, register promoted skills in `.claude-plugin/plugin.json` and `plugin.json`, and run `bun run check`.
