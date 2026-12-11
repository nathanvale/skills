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
The Claude Code Stop hook that keeps an agent working while `turbo run build test --affected` fails, and steps aside once after three blocked stops in a row. It is a kind of hook, and it counts blocked stops per checkout in the CLI's state folder, not the coordinators' **State folder**. See the README's repository CLI list, and see also **Gate**.
_Avoid_: Stop hook (names the Claude Code event, not this gate), edit gate, pre-stop check

**Package facts block**:
The generated part of a workspace package's `AGENTS.md`, between `<!-- BEGIN:agent-repo-template-package-facts -->` and `<!-- END:agent-repo-template-package-facts -->`: the package's name, path, build and test commands, dependencies and Turborepo task settings, rewritten from `package.json` and `turbo.json`. Everything outside the markers is hand-written. It is a kind of **Marked block**. See also **Workspace package**.
_Avoid_: Generated section, facts header, AGENTS.md template

**Marked block**:
Owned by agent-repo-template's glossary ([Marked blocks](https://github.com/nathanvale/agent-repo-template/blob/main/GLOSSARY.md#marked-blocks)); this entry only points there. Here, each skill's copy of shared text is one, written by `skills blocks sync` from `skills/marked-blocks/<block>.md`, and so is the **Package facts block**.
_Avoid_: managed block, generated block, region, fence

**Block marker**:
Owned by agent-repo-template's glossary ([Marked blocks](https://github.com/nathanvale/agent-repo-template/blob/main/GLOSSARY.md#marked-blocks)); this entry only points there. Here, a shared skill text marker reads `<!-- BEGIN:skills-blocks-<block> -->` or `<!-- END:skills-blocks-<block> -->`, naming the block and `skills blocks`, the command that owns it. A file that carries one source more than once names each copy `<source>@<place>`, such as `report-step@teach`.
_Avoid_: anchor, fence, sentinel, delimiter, tag

**Dependency advisory**:
Doctor finding `dependency-advisory`. A high or critical advisory that `bun audit --json` reports for an installed package, named with every direct dependency that brings it in: each package, walking up `bun why <package>` past peer edges, that the root package or a workspace package declares. The finding is advisory: it never changes the doctor's exit code or cause. Moderate and low advisories are ignored. See also **Finding**.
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

**Steer mode**:
The default mode of a skill that ships lessons, such as test-design or typescript-design: the agent was asked to design, write or change code, applies the skill's decisions, and does not explain theory or open a **Lesson**. A request to review goes to **Review mode**. See also **Review mode** and **Teach mode**.
_Avoid_: Default mode, work mode

**Review mode**:
The mode of a skill that ships lessons when the agent is asked to review: it changes nothing, scans the **Situations table** first, walks every line of the skill's checklist and names the clean ones, and traces each **Finding** through the code before reporting it. Each **Finding** is part of its report, which ends with one verdict: sound, fix-first or rethink. See also **Steer mode** and **Teach mode**.
_Avoid_: Audit

**Teach mode**:
The mode of a skill that ships lessons when a person asks to understand an idea: the agent names the decision, opens the matching **Lesson** for the person without reading it, answers questions, and returns to steer mode once the person decides. See also **Steer mode** and **Review mode**.
_Avoid_: Explain mode, tutor mode

**Lesson**:
A short HTML page for people that teaches one decision and names its source; it is part of a skill and listed in that skill's `lessons/README.md`. Agents open one in teach mode and never read one for their own work. See also **Situations table**.
_Avoid_: Tutorial, explainer

**Situations table**:
A skill's `situations.md` table that maps what the agent sees in the code to what to reach for, the source that backs it, and the matching **Lesson** when one exists. Each row has one owner skill; another skill that needs the row points to it.
_Avoid_: Lookup table, cheat sheet

**Owned copy**:
A PDF or EPUB of a cited book that the person owns and has given the agent a path to, recorded in their **Book library**. The agent cites from memory by chapter, item or section, reads an owned copy only to check a doubtful claim or in teach mode, and in teach mode shows it to the person; it never copies book text into a repository. See the skills' "Owned copies" sections.
_Avoid_: Your own copy, the user's copy, local copy

**Book library**:
The person's own record of each **Owned copy** path and whether the agent may offer to record more (`offer`). It is agent-written state in this plugin's data folder; [GLOSSARY-MAP.md](./GLOSSARY-MAP.md) names its location. Here library always means this record, never a code package.
_Avoid_: Library (bare), books.json

**Fitness function**:
An automated check that a design decision still holds, such as a layer, import or type rule. It covers compiler options, lint rules and structural checks; a review checklist a person applies is not one. **Gate** is a kind of fitness function.
_Avoid_: Architecture test

**Gate**:
A kind of **Fitness function** that blocks a change when it fails, such as a compiler option or a lint rule. A gate is a check, not a decision a skill states in prose. See also **Stop gate**, a hook that blocks an agent's stop rather than a change.
_Avoid_: Guard (a check inside the code under test)

**Finding**:
One problem a review reports: its file, line, the decision it breaks (or the lint rule) and the smallest fix. Here a finding is part of a **Review mode** report; for checks emitted by the repository doctor or the `atuin-history` doctor, see **Doctor finding**.
_Avoid_: Issue; correction (for the smallest fix)

**Doctor finding**:
One check result reported by either the repository doctor (such as **Dependency advisory**) or the `atuin-history` doctor (`{ check, status, cause, repair }`).
_Avoid_: Health check, diagnostic item

**Rule id**:
The short stable id, such as `decide.tag`, `check.masked-guard` or `row.child-process-cost`, that opens each Decide line, review checklist line and **Situations table** row of test-design, typescript-design, node-design and bun-design. Its first word is its family: `decide`, `check` or `row`. A **Use record** names rules by it.
_Avoid_: rule number, anchor, rule key

**Rule ledger**:
A skill's `rule-ledger.json`: its active **Rule id**s, which its rule lines carry exactly once, and its retired ones, which never come back. The skill's tests refuse a duplicate, dangling, silently removed or malformed id. Removing a rule moves its id from active to retired.
_Avoid_: rule registry, id list

**Use record**:
One format 2 JSON file a skill's `report add` writes about one use of that skill: the shared envelope (`format: 2`, `time`, `session`, `repository`, `skill`, `note`) plus its `kind` (`build`, `review` or `finding`). A `build` record carries the builder's fields (mode, task kind, **Rule id**s used, files opened, outcome as clean or a gap, pushback) and `commits` (a list of full 40-character first-parent commit SHAs stamped from git, or `"unknown"`). Format 1 files remain readable as `build` records with `commits: "unknown"`. See also **Review record** and **Finding record**. Records live one per file under `<state root>/<skill>/records/` (or `<state root>/none/records/` for a fix finding with `skill: "none"`), where the state root is `$NATHANVALE_SKILLS_STATE_HOME`, else `$XDG_STATE_HOME/nathanvale-skills`, else `$HOME/.local/state/nathanvale-skills`. Only `report add` writes one.
_Avoid_: feedback entry, log line, sighting

**Review record**:
A **Use record** of `kind: "review"`, written after a review report finishes. It holds `reviewed` (the full 40-character SHA of HEAD stamped from git, or `"unknown"`) and `cleanRules` (the **Rule id**s checked and found clean).
_Avoid_: review log, audit record

**Finding record**:
A **Use record** of `kind: "finding"` for a P0 or P1 problem (`source: "review" | "fix"`). The agent supplies judgment only (`priority`, `rule` or `"none"`, `gap`, `why`, plus `finding`, `expected` and `actual` on a fix, and `file` and `line` on a review finding); the CLI stamps `introducedBy` (the **Introducing commit**), and on a fix also stamps `fixedIn`, `file` and `line`. An **Escape** is a finding record with `source: "fix"`, and may carry `skill: "none"` with `rule: "none"` when no design skill owns the cause. P2 and P3 findings are refused and never recorded.
_Avoid_: bug record, defect entry

**Introducing commit**:
The full 40-character commit SHA stamped into a **Finding record**'s `introducedBy` field (or `"unknown"`), found by `git blame --first-parent`. For a review finding it is the commit that wrote the blamed line at HEAD; for a fix finding it is the newest commit by first-parent order among the lines the fix changed or removed in `HEAD^`, never the fix commit itself.
_Avoid_: blame commit, culprit commit, origin commit

**Origin**:
The builder identity `skills-retro` charges a gap or **Finding record** to when counting toward a **Retro pattern**: the build session whose `commits` list holds the **Introducing commit**, or else the **Introducing commit** itself when no build record holds it. A record with neither a known session nor a known commit has no origin and never inflates a pattern.
_Avoid_: source run, culprit session

**Usage baseline**:
The per-rule count (`used`, `clean`, `missed`) that `skills-retro` builds from clean and gap **Use record**s, **Review record**s and deduplicated **Finding record**s. Clean records never form a **Retro pattern**; they populate the baseline so a weak rule shows as used often and missed often.
_Avoid_: denominator table, clean stats

**Recording switch**:
The shared `switch.json` file directly in the use-records state root (`$NATHANVALE_SKILLS_STATE_HOME`, else `$XDG_STATE_HOME/nathanvale-skills`, else `$HOME/.local/state/nathanvale-skills`), controlled through `report switch on [--until YYYY-MM-DD]`, `report switch off`, and `report switch status` on the test-design, typescript-design, node-design, and bun-design bundled CLIs, with `NATHANVALE_SKILLS_RECORDING=on|off` overriding the file. When off, past its inclusive Australia/Melbourne until date, missing, or unreadable, `report add` returns skipped with cause `SUCCESS_RECORDING_OFF` and exit code 0 without writing anything.
_Avoid_: trial toggle, recording flag

**Record log**:
The store behind **Use record**s in `@repo/use-records`: `recordLog({ root, format, parse, maxBytes, files })` gives `append`, which writes a temp file in the folder, renames it into place, and syncs the folder and any created ancestors (returning `appended`, `appended-unconfirmed` when the rename published the record but folder sync failed, or `failed` before rename), and `list`, which reads every record and counts the oversized, unparseable and unknown-format ones and the leftover temp files. It is shaped so it can move into agent-cli-kernel as an add-on.
_Avoid_: ledger (the Google Contacts word), journal, state add-on

**Signature**:
`<skill>:<rule id>:<gap kind>`, built by `skills-retro` from each gap **Use record** when it reads, never stored; a `missing-rule` gap is keyed on its nearest rule. Old records regroup when the signature rule changes.
_Avoid_: fingerprint, key

**Candidate**:
A **Signature** seen in at least one, but fewer than the threshold of, distinct known sessions. Repeats in one session count once, and records with an unknown session never count.
_Avoid_: weak pattern, single

**Retro pattern**:
A **Signature** seen in the threshold (two unless `--threshold` says otherwise) or more distinct known sessions. `skills-retro` ranks them by sessions, then distinct repositories, then signature. The CLI's data calls them `patterns`.
_Avoid_: trend, recurring gap

**Cross-skill pattern**:
One gap kind on rules of one family (`decide`, `check` or `row`) seen with known sessions in two or more skills. It points at the shared pattern words, such as a **Marked block**, rather than one skill.
_Avoid_: suite pattern, global pattern

**Report step**:
The **Marked block** `skills/marked-blocks/report-step.md` that ends every mode of test-design, typescript-design, node-design and bun-design, one copy per mode (`report-step@steer`, `report-step@review`, `report-step@teach`). It points to the skill's `report.md` (synced from `skills/marked-blocks/report.md`), which tells the agent to run the skill's `report add` with this use's facts, and to finish on a confirmation or a refusal.
_Avoid_: feedback step, self-report, closing survey

**Eval case draft**:
The folder `<skill>--<rule id>--<gap kind>` that `skills-retro draft-eval <signature> --pack <folder>` makes in an eval pack, holding `brief.md` (what the records say and the task still to write) and `answer-key.json` (the rule and gap kind a run must report). It never overwrites a case that exists. The case must go red on the current skill and green after the fix.
_Avoid_: eval stub, test case

**Eval case**:
A complete case folder under `evals/skill-rules/` that holds `case.ts` (typed as `EvalCase` with a prompt, starter folder, non-empty argv checks and turn limit), `starter/`, `reference/` (passes every check), `mutant/` (fails at least one check), `sibling/` (a second case for the same rule with the same layout and no nested `sibling/`), and `results/`.
_Avoid_: benchmark task, eval prompt

**Trial**:
One execution of an **Eval case** under one arm (`old` at a skill commit, `new` at a skill commit, or `no-skill`) with pinned `model`, `harness` and `turnLimit`, saved as one format 1 JSON file under `results/`. Comparisons run `k = 5` trials per arm.
_Avoid_: attempt, sample run

**Verdict**:
The pure classification (`fixed`, `false-alarm`, `redundant`, `unproven`, or `unchecked`) returned inside `VerdictResult` by `verdict()` in `@repo/use-records`, the single owner of trial thresholds, `k = 5` completeness, pin equality, regression gating and precedence. Mixed pins are refused as `{ ok: false, kind: "mixed-pins" }`.
_Avoid_: score, grade, pass rate

**Redundant case**:
An **Eval case** whose `no-skill` trials pass 5 of 5: `verdict()` labels it `"redundant: the model already applies this rule"`, marking it as a candidate for deletion. It takes precedence over `false-alarm` so it never counts as one.
_Avoid_: trivial case, baseline pass
**History entry**:
One redacted Atuin shell history row returned by `atuin-history`: time, exit status, semantic outcome, duration in milliseconds, author kind, shell, **Location marker**, and **Shape**. Raw commands, arguments, paths, hosts, users, and sessions never appear.
_Avoid_: Command record, history item

**Shape**:
The privacy-bounded summary of a shell command derived by the `atuin-history` tokeniser and allow-list: allow-listed program name (or `<other>`), de-duplicated option names, and argument count.
_Avoid_: Redacted command, command signature

**Location marker**:
The relative relation between a **History entry**'s working directory and the caller's folder (`directory`, `workspace`, `elsewhere`, or `unknown`), emitted by `atuin-history` in place of any filesystem path.
_Avoid_: Path tag, scope label

**Atuin pin**:
The Atuin version recorded under `[tools]` in `skills/productivity/atuin-history/mise.toml` (for example `atuin = "18.26.0"`), compared against the installed and latest Atuin by `atuin-history doctor`. Pin (the kernel glossary's term) stays the kernel pin.
_Avoid_: Pin (bare), version lock

**Worst status**:
The highest-severity status across a run's **Doctor finding**s (`fail` > `warn` > `ok` > `skipped`, with `skipped` lowest, below `ok`), reported by a skill's `doctor` instead of **Verdict**.
_Avoid_: Verdict, overall grade

**RemCTL agent report**:
RemCTL's `doctor --for-agent --json` output, parsed in one module (`src/agent-report/rules.ts`) into readiness, host team ID and check rows.
_Avoid_: remctl doctor JSON, raw doctor output

**Readiness gate**:
`access.effective.ready` in a **RemCTL agent report**, paired with `capabilityHost.fullReady` to decide whether RemCTL is ready for agents.
_Avoid_: ready flag, effective flag

**Attended step**:
A setup step only the person at the Mac can do, because macOS reserves it for them, such as the password prompt, Gatekeeper's Open, a Reminders or Automation Allow, adding the host in Full Disk Access, or clicking Install in Raycast; an agent names it and waits.
_Avoid_: manual step, human step, interactive prompt
