# Skills plugin

The `nathanvale/skills` plugin ships agent skills and Claude Code and Antigravity hooks. This glossary names the ideas behind its catalog rules and hooks.

## Language

**Workspace package**:
A private Bun workspace package named `@repo/<folder>`. A skill or hook that ships code is one, in its own folder beside its `SKILL.md` (source, tests and committed bundle together); internal code that ships only inside them, such as `@repo/bundler` and `@repo/test-support`, lives in `packages/`. Prose-only skills stay plain folders.
_Avoid_: Mirror rule, top-level src

**Coordinator reground**:
The short note the plugin puts back into a registered coordinator session's context after compaction. It tells the coordinator what to reread and confirm before any gated act. See the README's [Hooks](./README.md#hooks) section.
_Avoid_: Compaction reminder, context restore

**State folder**:
The one folder that holds the coordinators' shared state: their standing orders, each coordinator's own folder, the coordinator roster, and compaction cursors. See the README's [Hooks](./README.md#hooks) section.
_Avoid_: State dir, coordination folder

**Coordinator roster**:
The list, kept in the state folder, of sessions registered as coordinators. Each entry names one session and that coordinator's folder. See the README's [Hooks](./README.md#hooks) section.
_Avoid_: Registry, allowlist

**Compaction cursor**:
The per-conversation JSON file under `<state folder>/compaction-cursors/<conversationId>` that stores the last handled `CHECKPOINT` step index, scanned byte offset, and `prefixSha256` continuity hash for an Antigravity transcript. The hook uses it to fire one coordinator reground per compaction and resets it when a transcript truncates or rewrites. See the README's [Hooks](./README.md#hooks) section.
_Avoid_: Checkpoint cache, transcript offset, scan state

**Typed drift**:
Validation rule `typed-drift`. A skill whose `SKILL.md` sets `disable-model-invocation: true` without an `agents/openai.yaml` that sets `policy.allow_implicit_invocation: false`, leaving Codex able to invoke it implicitly. Also a `disable-model-invocation` value other than the YAML boolean `true` (for example `"true"`, `yes` or `false`), which Claude Code and Pi read as automatic.
_Avoid_: Missing Codex policy

**Auto drift**:
Validation rule `auto-drift`. A skill whose `agents/openai.yaml` sets `policy.allow_implicit_invocation: false` while its `SKILL.md` lacks `disable-model-invocation: true`, leaving Claude Code and Antigravity able to invoke it implicitly.
_Avoid_: Reverse drift

**Stray skill**:
Validation rule `stray-skill`. A `SKILL.md` file under `skills/` that does not sit at `skills/<known-bucket>/<skill>/SKILL.md`.
_Avoid_: Orphan skill, misplaced skill

**Manifest drift**:
Validation rule `manifest-drift`. A mismatch between promoted skills under `skills/` and the `"skills"` array in `plugin.json` or `.claude-plugin/plugin.json`.
_Avoid_: Manifest desync

**Floating skill**:
Rule `floating-skill`. A `SKILL.md` file (or symlink to one) sitting in a user-level agent skills folder (`.claude/skills`, `.agents/skills`, `.codex/skills`, `.gemini/config/skills`, or `.pi/agent/skills`) outside a plugin or repository, excluding tool-owned app folders. `floating-skill check` fails when any exist; `floating-skill list` returns them as data. See agent-engineering ADR 0003.
_Avoid_: Loose skill, unmanaged skill

**Stop gate**:
The Claude Code Stop hook that keeps an agent working while `turbo run build test --affected` fails, and steps aside once after three blocked stops in a row. It is a kind of hook, and it counts blocked stops per checkout in the CLI's state folder, not the coordinators' **State folder**. See the README's repository CLI list.
_Avoid_: Stop hook (names the Claude Code event, not this gate), edit gate, pre-stop check

**Package facts block**:
The generated part of a workspace package's `AGENTS.md`, between `<!-- BEGIN:agent-repo-template-package-facts -->` and `<!-- END:agent-repo-template-package-facts -->`: the package's name, path, build and test commands, dependencies and Turborepo task settings, rewritten from `package.json` and `turbo.json`. Everything outside the markers is hand-written. See also **Workspace package**.
_Avoid_: Generated section, facts header, AGENTS.md template

**Dependency advisory**:
Doctor finding `dependency-advisory`. A high or critical advisory that `bun audit --json` reports for an installed package, named with every direct dependency that brings it in: each package, walking up `bun why <package>` past peer edges, that the root package or a workspace package declares. The finding is advisory: it never changes the doctor's exit code or cause. Moderate and low advisories are ignored.
_Avoid_: Vulnerability warning, audit failure

**taxonomy-design**:
The [taxonomy-design](./skills/engineering/taxonomy-design/SKILL.md) skill structures glossary vocabulary and audits terms across contexts. domain-modeling owns finding and recording terms during design.

**Markdown database pattern**:
The `frontmatter-design` model that treats a Markdown vault, wiki, or docs site as a database: a file is a record, its properties are columns, a folder is a table, and a saved view is a query. See [frontmatter-design](./skills/engineering/frontmatter-design/SKILL.md).
_Avoid_: Note database, frontmatter database, vault-as-database

**Base layer**:
The lowest schema layer in `frontmatter-design`: the fields every record requires, stored in a fixed order. See [frontmatter-design](./skills/engineering/frontmatter-design/SKILL.md).
_Avoid_: Core fields, global fields, common fields

**Family layer**:
The middle schema layer in `frontmatter-design`: the fields shared by one record family and kept out of the base layer. See [frontmatter-design](./skills/engineering/frontmatter-design/SKILL.md).
_Avoid_: Group fields, category fields, section fields

**Type or archetype layer**:
The top schema layer in `frontmatter-design`: the extra fields needed by one record type or archetype and kept out of unrelated records. See [frontmatter-design](./skills/engineering/frontmatter-design/SKILL.md).
_Avoid_: Subtype fields, leaf fields, record extras
