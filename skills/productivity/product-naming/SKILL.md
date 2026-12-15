---
name: product-naming
description: Name a developer product from real repo ADRs with 4 territories, automated registry/GitHub/PATH/RDAP knockout screening, and in-situ finalists.
disable-model-invocation: true
---

# Product naming

Turn a developer product's real architecture into a distinctive, spoken-clear, terminal-friendly name backed by verified zero-collision screening across registries, GitHub, PATH, domains, and Class 9/42 web search. Domain terms are defined in [GLOSSARY.md](GLOSSARY.md).

Run the bundled CLI with `bun --no-env-file <skill-dir>/dist/cli.mjs <route>` so stray `.env` files in the target repository never override `GH_TOKEN` or `GITHUB_TOKEN`. All three routes (`doctor`, `screen`, and `variants`) are read-only and never modify repository files.

## Steps

### 1. Write the 1-page Naming brief and Brand architecture

Read the repository's actual ADRs, `package.json` (or build manifest), glossary, and README before writing a word. Produce a concise 1-page **Naming brief** covering:

- **Product truth:** The concrete architectural invariants from the repo's ADRs (not generic slogans).
- **Explicit non-goals:** Three or four concrete exclusions the name must resist (for example: no single-app lock-in, no AI-hype tropes, no personal-only ceiling).
- **Brand architecture:** Classify every companion repository or package before generating names:
  - **Core product** (`<name>`, primary registry package, CLI binary, GitHub org)
  - **Official adapters and kits** (`<name>/subpath`, `@<name>/*`, sibling adapter repos)
  - **Reference starters** (`<name>/starter-*`, copy-and-own examples proving mechanism-not-policy)
  - **Unbranded consumers** (private user instances mounted on `<name>`, kept separate from product SKUs)
- **Sibling-suite cohesion (when naming beside existing sister tools):** List existing sibling names so new **Name candidate**s stay tonally coherent without overlapping phonetically.
- **Phonetic target and surfaces:** Pick the **Sound Symbolism** profile (crisp plosives `p/t/k` for precision and speed, or warm sonorants `l/m/n/r` for calm durability), default to 1-2 syllables with **Trochaic Meter** (`STRONG-weak`) or a sharp monosyllable, name the primary registry (`npm`, `pypi`, or `crates`), and list the real in-situ surfaces (CLI command, import path, code/config marker, GitHub tagline, spoken pitch or podcast intro).

Done when every invariant cites a real repo file or ADR, non-goals are explicit, and every companion repo sits in one **Brand architecture** slot. **Stage-gate:** unless the user already locked the **Naming brief** and **Brand architecture** in their prompt, pause here and confirm them before spending screening budget on 150 to 300+ candidates per **Territory**.

### 2. Explore 4 distinct Territories (Double Diamond divergence)

Design 4 genuinely distinct **Territories** so the user can choose a brand direction before picking a word. Tag each **Territory** with its **Abercrombie Scale** band (`Suggestive`, `Arbitrary`, or `Fanciful` - zero descriptive compounds).

Generate **150 to 300+ raw Name candidates per Territory** before running the screen:

- 1-2 syllables, lowercase ASCII `[a-z]+`, ideally 4-9 characters.
- Single obvious English spelling (**CarPlay test**: heard once at highway speed, typed right on the first try).
- Keep the pool clean using the phonetic, homophone, and **Disaster check** rules in [references/screening.md](references/screening.md).

Done when all 4 **Territories** have large candidate pools ready for the automated **Knockout screen**.

### 3. Run the automated Knockout screen

First run `doctor` to inspect GitHub authentication (`GH_TOKEN`, `GITHUB_TOKEN`, or `gh auth token`), `man(1)`, and `PATH` indexing (`worst` status + per-check findings). Batches over 30 candidates refuse fast when GitHub is unauthenticated (unless `--allow-unauthenticated` is passed) so large runs never silently degrade into `429` noise:

```sh
bun --no-env-file <skill-dir>/dist/cli.mjs doctor --json
```

Pipe the **Territory** pools (`{ "territory-a": [...], ... }`) over stdin (`--input -`) and run the bundled CLI fast-to-slow:

```sh
bun --no-env-file <skill-dir>/dist/cli.mjs screen \
  --primary npm \
  --input - \
  --skip-github-repos \
  --skip-rdap \
  --json <<'EOF'
{"territory-a": ["candidateone", "candidatetwo"]}
EOF
```

The CLI runs **Knockout checks** in selectivity order (`PATH` and Homebrew first, then exact primary registry, then GitHub account, and only then `man(1)` and **Similar-name variant** hyphen/underscore/dot fan-out) to minimize HTTP calls. If any **Territory** yields fewer than 4 **Preliminary pass**es, run a second divergent wave.

On the 20-30 **Preliminary pass**es, run the full pass with paced GitHub exact-name repo audits, secondary registries (`pypi`, `crates`), and **RDAP** `GET` domain checks (`.dev`, `.app`, `.sh`, `.io`, `.com`), plus offline phonetic (Metaphone) and visual lookalike (Damerau-Levenshtein) checks:

```sh
bun --no-env-file <skill-dir>/dist/cli.mjs screen --primary npm --input - --json < preliminary-passes.json
bun --no-env-file <skill-dir>/dist/cli.mjs variants --name <candidate>... --sibling <existing>... --json
```

Review the four **Screen outcome** buckets returned by `screen`:

- `survivors`: Passed every automated **Knockout check** that ran. A run with `--skip-github-repos` does not check GitHub repositories, so run that check before manual clearance.
- `triage`: Clear on every hard **Knockout check**, with only a soft signal (an **Inactive repository** on GitHub or a secondary-registry-only hit). Inspect stack context manually before promoting or cutting.
- `needsRecheck`: Hit a `429` or transient error on a primary registry or GitHub **Knockout check**. Resume only those candidates by feeding the prior JSON output back with `--retry-recheck`:

```sh
bun --no-env-file <skill-dir>/dist/cli.mjs screen --primary npm --input - --retry-recheck --json < prior-run.json
```

- `cut`: Hard collision on `PATH`, `man(1)`, Homebrew, primary registry, **Similar-name variant** (for `npm` primaries), GitHub account, or an **Active repository** on GitHub.

Then complete manual web clearance in [references/screening.md](references/screening.md) for every **Survivor** (and any promoted **Triage candidate**) before presenting it: **Likelihood of Confusion** (sight/sound/autocorrect/plural neighbors), **Nice Class 9 and 42** vs. unrelated-class trademarks, **Search noise floor**, and **Disaster check**. Cut any active Class 9/42 collision.

Done when 8 to 10 **Finalists** (2 to 3 per **Territory**) pass every automated and web **Knockout check** with zero active Class 9/42 collisions and at least one verified claimable dev domain.

### 4. Present the top 8 to 10 Finalists in-situ

Group **Finalists** by **Territory** (include a brief summary of notable near-misses cut by the screen so the user sees the bar). For every **Finalist** show:

- One-line meaning, syllable count, character count, and **CarPlay test** note
- **CLI command:** `<name> <real subcommand>`
- **Import and Brand architecture:** `<name>/<subpath>` and companion repo names
- **Real code/config artifact:** Exact repo surface (for example a block marker, env prefix, or config key)
- **GitHub tagline:** One concise line matching the **Naming brief**
- **Spoken pitch or podcast intro:** One natural sentence meant to be read aloud
- **Clearance card:** Verified RDAP domains (`.dev`, `.sh`, `.io`, `.com`), `Class 9/42` status plus any unrelated-class trademark note, **Search noise floor** grade (`Clean`, `Clean with .dev`, or `Noisy`), and a one-line **Year-3 Stretch Test**

Stop and ask the user to pick a **Territory** (or immediate favorites) first.

Done when every **Finalist** shows all in-situ artifacts and clearance fields and the user has the floor to pick a direction.

### 5. Converge to Top 3 and deliver the Claim playbook

Once the user picks a direction or favorite:

1. Stress-test the front-runner against 2 tight peers from the same **Territory** (all passing the same zero-collision screen) across ergonomics, domain status, trademark nuance, and Year-3 stretch.
2. When the user locks the final name, deliver an ordered defensive **Claim playbook**:
   - Primary domain (`.dev`, optional `.sh` redirect)
   - GitHub org (`github.com/<name>`)
   - Primary registry package (`<name>` plus `@<name>` org/scope)
   - Optional secondary handles (podcast/social)
   - Exact permanent code-grammar audit in the repo (package name, block markers, env vars, XDG paths, `public-surface.json`) to update before v1 freezes.

Done when the user has a locked name and an ordered **Claim playbook** and rename checklist grounded in the repo's files.
