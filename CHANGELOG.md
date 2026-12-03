# skills

## 0.1.0

### Minor Changes

- [#11](https://github.com/nathanvale/skills/pull/11) [`bbf4d9a`](https://github.com/nathanvale/skills/commit/bbf4d9a1467783a7fe43390bca93cfcfe4f765ae) - Added the incubating google-contacts skill under skills/in-progress/google-contacts with a standalone bundled agent-cli-kernel CLI and runtime-factory build support.

- [#11](https://github.com/nathanvale/skills/pull/11) [`bbf4d9a`](https://github.com/nathanvale/skills/commit/bbf4d9a1467783a7fe43390bca93cfcfe4f765ae) - Added a Claude Code SessionStart hook to the plugin that puts a short reground note back into a registered coordinator session's context after compaction, and stays silent for every other session. The hook reads its roster from the state folder set by COORDINATION_STATE_DIR, which defaults to $XDG_STATE_HOME/my-agent-dojo/agent-coordination or $HOME/.local/state/my-agent-dojo/agent-coordination.
  
  Action: To opt a coordinator session in, write its roster entry under `<state folder>/coordinator-roster` as the README's Hooks section shows. Set COORDINATION_STATE_DIR in the environment Claude Code starts with to move the state folder. The hook needs bun on PATH.

- [#29](https://github.com/nathanvale/skills/pull/29) [`4b6334f`](https://github.com/nathanvale/skills/commit/4b6334f99676e8b4c5be1eda330d9dde432d0e58) - Added the `cv-tailor` productivity skill under `skills/productivity/cv-tailor/` with a standalone bundled `agent-cli-kernel` CLI (`src/cv-tailor/`), deterministic Word generation, Poppler-backed PDF checks, recruiter Boolean search, seeded blind-test pile generation, synthetic fixtures, and README catalog coverage.

- [#40](https://github.com/nathanvale/skills/pull/40) [`5e64d2a`](https://github.com/nathanvale/skills/commit/5e64d2a1bfdcf6bf365d24739a0a6ea371f45302) - Each skill or hook that ships code is now a private Bun workspace package beside its `SKILL.md`, built and tested by Turborepo 2.11.13 with a cache shared across git worktrees. Shipped skills and hooks behave as before; the coordinator reground hook now lives at `hooks/coordinator/reground/reground.sh`, and both hook wirings point there. To work on this repository, run `bun install --frozen-lockfile`, then `bun run check`; `bun run doctor` names the install command for the Turborepo skill if it is missing.

- [#11](https://github.com/nathanvale/skills/pull/11) [`bbf4d9a`](https://github.com/nathanvale/skills/commit/bbf4d9a1467783a7fe43390bca93cfcfe4f765ae) - Removed the fixed version from the Claude Code plugin manifest, so Claude Code now uses the commit as the plugin version and every merged change reaches installs on the next update; a test now fails if either Claude plugin manifest gains a version.
  
  Action: Run `claude plugin marketplace update nathanvale`, then `claude plugin update nathanvale-skills@nathanvale`.

- [#11](https://github.com/nathanvale/skills/pull/11) [`bbf4d9a`](https://github.com/nathanvale/skills/commit/bbf4d9a1467783a7fe43390bca93cfcfe4f765ae) - Added the model-invoked xdg engineering skill with XDG Base Directory v0.8 path rules and primary source references.

- [#11](https://github.com/nathanvale/skills/pull/11) [`bbf4d9a`](https://github.com/nathanvale/skills/commit/bbf4d9a1467783a7fe43390bca93cfcfe4f765ae) - Added a root hooks.json Antigravity PreInvocation hook (coordinator-compaction-reground) that shares the coordinator roster, state folder, shell wrapper, and reground wording with Claude Code. For rostered Antigravity conversations, it incrementally scans transcriptPath for new DONE CHECKPOINT steps, injects one coordinator reground message per compaction, and tracks progress in `<state folder>/compaction-cursors/<conversationId>` while keeping non-rostered turns on a shell-only fast path.
  
  Action: Install or update the plugin in Antigravity and register coordinator conversations under `<state folder>/coordinator-roster` using ANTIGRAVITY_CONVERSATION_ID as shown in the README's Hooks section. The hook needs bun on PATH.

- [#44](https://github.com/nathanvale/skills/pull/44) [`32e4b7e`](https://github.com/nathanvale/skills/commit/32e4b7e2f47847702508838cc70a32a84124c61b) - Fallow 3.52.0 with its agent features. `bun run check` also fails when a fixed finding keeps its recorded hit, the commit hook (`.githooks/pre-commit`, set by `bun install`) runs `fallow audit --staged`, and Fallow refuses a weakened test or an added suppression. Recorded hits moved to `recorded-hits/`. `bun run doctor` warns when the `.fallow` cache is above 512 MB and names `bunx fallow audit-cache prune`. A nightly workflow reports the mutants that no test kills.

- [#46](https://github.com/nathanvale/skills/pull/46) [`3ae568f`](https://github.com/nathanvale/skills/commit/3ae568f867ab6188599c286441f7302399f69141) - Lint, Markdown and format output for agents. `bun run lint` prints one line per finding with the rule's docs page (every custom rule now has one in `config/rule-docs/`), runs with `--concurrency auto` and no ESLint cache, and refuses YAML, TOML and JSONC parser packages in favour of Bun's built-in readers, reads bulk suppressions from `recorded-hits/eslint-suppressions.json`, which CI refuses to grow. rumdl lints all Markdown through agent-gates' docs config (`bun run lint:md`, `bun run lint:md:fix`). Biome prints concise output, formats YAML explicitly, adds `format:changed`, and the commit hook formats staged files. `bun run doctor` names the slow-lint route.

### Patch Changes

- [#24](https://github.com/nathanvale/skills/pull/24) [`1be8d42`](https://github.com/nathanvale/skills/commit/1be8d42a8fc4e11ed444ca112c48256892e31698) - Switch the compaction-reground hook to use the kernel's `xdgBaseFolder` and `readRootedFile` helpers (refusing linked folders, symbolic links, hard links, non-regular files, and over-limit reads on roster entries and cursor files) and bundle it as a zero-dependency module at `hooks/coordinator/dist/compaction-reground.mjs`.

- [#22](https://github.com/nathanvale/skills/pull/22) [`0f1a5e6`](https://github.com/nathanvale/skills/commit/0f1a5e6e52c71b2b13ceef729a56042cce010f29) - Scan Pi's user skills folder (`.pi/agent/skills`) in `skills floating-skill check` and `skills floating-skill list`.

- [#49](https://github.com/nathanvale/skills/pull/49) [`69b8bf6`](https://github.com/nathanvale/skills/commit/69b8bf65b27159533ad1814c571475e3df3b509d) - The repository's own tools now run on the front-door CLI: `skills tasks run` (run by `bun run tasks`), `skills prune` (run by `bun run prune`), `skills setup` (run by `bun run setup`), `skills agents check` and `skills agents sync` (run by `bun run agents:check` and `bun run agents:sync`), a Claude Code Stop hook `skills stop-gate`, and `skills pending`. Each has JSON output, help and refusals that end with a repair. The doctor now warns inside an agent session that lacks `AGENT=1` or `NO_COLOR=1`. `bun run prune` now refuses an out-dir that already holds files.

- [#49](https://github.com/nathanvale/skills/pull/49) [`c04c8c0`](https://github.com/nathanvale/skills/commit/c04c8c090e727e8803bc12d01b3a59d31a6ddbb5) - The recorded size check now runs on the front-door CLI as `skills recorded-size check --base <revision>` (run by `bun run check:recorded-health-sizes` and CI), with structured refusals and repair hints. It replaces `scripts/check-recorded-health-sizes.ts` and `scripts/fallow-health-at-base-settings.ts` with the same behaviour.

- [#20](https://github.com/nathanvale/skills/pull/20) [`4cf55d7`](https://github.com/nathanvale/skills/commit/4cf55d70b5e808b29c55163637559f90a7676dc6) - Updated step 1 of the coordinator reground note to name `STANDING-ORDERS.md` and `WORKING-INSTRUCTIONS.md`, require stating the map's version, and require reading `rules/merging.md` before any merge ruling or merge.

- [#23](https://github.com/nathanvale/skills/pull/23) [`21d6ab9`](https://github.com/nathanvale/skills/commit/21d6ab9fb1d181e4de2519d9aee8f2ed229a138b) - Moved the kernel Pin from 5eb8f29 to 7a3c430

- [#21](https://github.com/nathanvale/skills/pull/21) [`c9f3288`](https://github.com/nathanvale/skills/commit/c9f3288d2dd8bf93cb05778222b5ee7a6ec30138) - Add a `pi` package manifest to `package.json` listing promoted skills, validate `package.json` `pi.skills` in `skills validate` (`missing-manifest` when absent, `invalid-manifest` on mismatch), and refuse non-boolean-true `disable-model-invocation` values as `typed-drift`.

- [#49](https://github.com/nathanvale/skills/pull/49) [`e735f3e`](https://github.com/nathanvale/skills/commit/e735f3e8cb7aeed8195ac9c6ac615bd712d5ccce) - Two of the repository's own checks now run on the front-door CLI: `skills bundles check` (run by `bun run check:bundles`) and `skills changesets gate` (run by `bun run check:changesets`), each with structured refusals and repair hints. The package scripts keep their names, so nothing changes for callers.

- [#11](https://github.com/nathanvale/skills/pull/11) [`bbf4d9a`](https://github.com/nathanvale/skills/commit/bbf4d9a1467783a7fe43390bca93cfcfe4f765ae) - Fixed the coordinator reground note so a coordinator that gets a message mid-reground finishes rereading its rules and unit state before acting on it, and so the super-coordinator folder is told to write its state in STATE.md instead of messaging itself.

- [#14](https://github.com/nathanvale/skills/pull/14) [`ce22d3e`](https://github.com/nathanvale/skills/commit/ce22d3ecb2aa354d57b277a2003615e5b6ab6582) - Added the loaded `experimental` bucket and registered the `delivery-slice` and `test-runner` skills.

- [#26](https://github.com/nathanvale/skills/pull/26) [`9bdba85`](https://github.com/nathanvale/skills/commit/9bdba85f80352cc56448317574f0d31c00b36c6f) - Moved the kernel Pin from 7a3c430 to 64e0faa

- [#48](https://github.com/nathanvale/skills/pull/48) [`46eacc5`](https://github.com/nathanvale/skills/commit/46eacc50b69a8402f98c9d4154e4c35780b48bdd) - Installs now refuse npm package versions published less than three days ago (`minimumReleaseAge = "3d"` in `bunfig.toml`); GitHub-sourced dependencies such as `agent-cli-kernel` are not affected. The hosted check runs `bun audit --audit-level=high` and fails on a high or critical advisory. `cross-spawn` moves from 7.0.6 to 7.1.0 to clear the critical Windows command-injection advisory GHSA-ghv9-86vm-4v8m. `bun run doctor` now names each high or critical advisory with the direct dependency that brings it in, without changing its exit code.

- [#11](https://github.com/nathanvale/skills/pull/11) [`cc411b2`](https://github.com/nathanvale/skills/commit/cc411b2ea60094c87256485bbb35aa81437a2a1e) - Upgraded template 9ed0d31 to 80a63a7

- [#28](https://github.com/nathanvale/skills/pull/28) [`d9c13aa`](https://github.com/nathanvale/skills/commit/d9c13aa1c68851353f6d78529e8afb83e10ed878) - Upgraded template c300ddf to 7f7cc4a

- [#12](https://github.com/nathanvale/skills/pull/12) [`76c849a`](https://github.com/nathanvale/skills/commit/76c849a3f1b5263bbc266a0713e4f92622bd520b) - Added the ci-reproduce, test-design, imessage-reader, and linear-intake skills to the public nathanvale-skills plugin.

- [#15](https://github.com/nathanvale/skills/pull/15) [`5f59e26`](https://github.com/nathanvale/skills/commit/5f59e2621112b43b72af46a9c14eda1a63404c7e) - Make ci-reproduce, imessage-reader and xdg typed-only in Claude Code, Codex and Antigravity: each carries `disable-model-invocation: true` and an `agents/openai.yaml` with implicit use off.

- [#28](https://github.com/nathanvale/skills/pull/28) [`56f98cc`](https://github.com/nathanvale/skills/commit/56f98cccbf7331c1c2ced5fccd4647216e6c52cb) - Move skill CLI and hook bundles onto the template bundle builder

- [#16](https://github.com/nathanvale/skills/pull/16) [`6e3227f`](https://github.com/nathanvale/skills/commit/6e3227f237bbedbd5e70a0465d469f092cdafa2f) - Enforce skill-home drift checks in `skills validate`: flag reverse invocation drift (`auto-drift`) and stray `SKILL.md` files outside known buckets (`stray-skill`), and name each marker and manifest rule (`typed-drift`, `auto-drift`, `stray-skill`, `missing-manifest`, `invalid-manifest`, `manifest-drift`) with an ADR 0003 pointer.

- [#11](https://github.com/nathanvale/skills/pull/11) [`bbf4d9a`](https://github.com/nathanvale/skills/commit/bbf4d9a1467783a7fe43390bca93cfcfe4f765ae) - Added the MIT licence, removed the blank line Biome put after each skill's opening front matter fence, and kept user-only skills out of Codex's automatic skill list; validate now refuses both mistakes.

- [#34](https://github.com/nathanvale/skills/pull/34) [`4af9d91`](https://github.com/nathanvale/skills/commit/4af9d9196a0627af950bcf6fd26b156bff0dabba) - Add the model-invoked `frontmatter-design` engineering skill and its primary source references.

- [#31](https://github.com/nathanvale/skills/pull/31) [`5b4b62a`](https://github.com/nathanvale/skills/commit/5b4b62acf20f1b99de8f3ee334d386eac37a8857) - Add taxonomy-design for glossary structure, vocabulary audits, and naming metaphor comparisons alongside domain-modeling.

- [#18](https://github.com/nathanvale/skills/pull/18) [`7815b1a`](https://github.com/nathanvale/skills/commit/7815b1a175b8c7d5d55d6d46cf061cbf16af6c84) - Add a read-only `skills floating-skill check` command (`--home <path>`) that scans user-level agent skill folders for floating skills (`floating-skill`, `DOMAIN_FLOATING_SKILLS`) per agent-engineering ADR 0003.

- [#19](https://github.com/nathanvale/skills/pull/19) [`9165b41`](https://github.com/nathanvale/skills/commit/9165b415e4830fa646abf69b3f42c1dbda7360e9) - Port `verify-delivery-slice` as a repository-local verifier skill under `.agents/skills/verify-delivery-slice/` (linked at `.claude/skills/verify-delivery-slice`) targeting `skills/experimental/delivery-slice` in `nathanvale-skills`.

- [#17](https://github.com/nathanvale/skills/pull/17) [`5eaab51`](https://github.com/nathanvale/skills/commit/5eaab517e97bf8e9594a4319ba17bc6007130a44) - Upgraded template 80a63a7 to f5f5ea7 (through c8ff27c) and moved the kernel Pin from a006774 to 5eb8f29. Brings `check:recorded-health-sizes`, the single test-run folder (`scripts/test-run.ts` and the `bunfig.toml` preload), the hosted growth step that fails without a base commit, and the test run's leftover check that ignores Bun's own `bun-node` folder and other users' entries.
