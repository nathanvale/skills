# Screening and naming reference

Consult this reference during Steps 2, 3, and 4 of [SKILL.md](../SKILL.md). Canonical domain terms live in [GLOSSARY.md](../GLOSSARY.md).

## Abercrombie Scale (Spectrum of Distinctiveness)

Target only the top three bands:

| Band | Meaning | Examples | Use in this skill |
| --- | --- | --- | --- |
| **Fanciful** | Coined word with no prior dictionary meaning | `Kodak`, `Zed`, `Vercel` | Allowed when phonetically spelled and single-spelling clear |
| **Arbitrary** | Real word unrelated to software | `Apple`, `Stripe`, `Rust`, `Silkoak` | Strong choice for zero category ceiling |
| **Suggestive** | Evokes a property via metaphor or imagination | `Rollpin`, `Obsidian`, `Linear`, `Stempost` | Strong choice when grounded in core ADRs |
| **Descriptive** | Directly describes the tool or category | `WikiCore`, `AgentNotes`, `DocGuard` | Reject |
| **Generic** | Common category name | `Wiki`, `Notes`, `CLI` | Reject |

## Sound Symbolism and Prosody

- **Voiceless plosives (`p`, `t`, `k`) and hard consonants (`b`, `d`, `g`):** Feel crisp, mechanical, deterministic, and fast (`rollpin`, `bun`, `git`, `stripe`). Good fit for runtimes, CLIs, compilers, and integrity tools.
- **Sonorants (`l`, `m`, `n`, `r`) and open vowels:** Feel calm, spacious, and durable (`linear`, `loom`, `silkoak`). Good fit for writing, archival, or calm workspace tools.
- **Trochaic Meter (`STRONG-weak`):** Two-syllable words stressed on syllable one (`ROLL-pin`, `STEM-post`, `DOC-ker`) land cleanly in spoken speech and podcast audio. Prefer monosyllables or trochees over weak-strong iambs (`be-LAY`, `es-TREAT`).

## CarPlay test, Phonetic, Lookalike, and Disaster check Filter

Cut any **Name candidate** that fails any of these checks before or during Step 3:

- **Silent letters or ambiguous clusters:** `knurl`, `plumb`, `gnarl`, `quoin`, `quipu`, `wrasse`, `chamois`.
- **Homophones and pronunciation splits:** `pawl`/`Paul`, `broach`/`brooch`, `stile`/`style`, `rabbet`/`rabbit`, `awl`/`all`, `auger`/`augur`, `maul`/`mall`, `petrel`/`petrol`, `leadscrew` (`leed` vs. `led`).
- **US/UK spelling splits:** `miter`/`mitre`, `ochre`/`ocher`, `vise`/`vice`, `caliber`/`calibre`.
- **Double consonants (`double-consonant` flag):** Inspect flagged names manually. Familiar everyday doubles (`rollpin`) pass the **CarPlay test** easily; unfamiliar doubles (`jarrah`, `ferrule`, `stannite`) should be cut.
- **Visual lookalikes and phonetic twins (`variants` CLI):** Run `product-naming variants` with existing sibling names and major category tools via `--sibling` to flag both Metaphone phonetic collisions (`rollpin`/`rolpin`) and Damerau-Levenshtein visual lookalikes within 1-2 edits (`plankway`/`planyway`, `tailband`/`tailwind`).
- **Disaster check:** Say the word aloud in a podcast sentence and check for unintended profanity, anatomical/slang puns (`annals`, `cockle`), or embarrassing meanings in English, Spanish, French, German, and Japanese.

## Screen outcome Buckets

The bundled `product-naming screen` CLI sorts every **Name candidate** into four **Screen outcome** buckets instead of conflating soft signals with hard collisions:

- **`survivor`:** Free across local binaries, primary registry, GitHub account, and secondary registries. GitHub repositories are free only when the run included the repository check.
- **`triage`:** Clear on every hard **Knockout check**, with only a soft signal such as an **Inactive repository** on GitHub (archived, or 0 stars with no push in the past 12 months) or a secondary-registry-only hit (`pypi`/`crates` when targeting `npm`). Inspect stack context before promoting or cutting.
- **`needs-recheck`:** Rate-limited (`429`/`403`) or transient network error (`unknown`) on a primary registry or GitHub **Knockout check**. Re-run directly via `--retry-recheck`.
- **`cut`:** Hard collision on `PATH`, `man(1)`/`man(8)`, Homebrew, primary registry, **Similar-name variant**, GitHub account, or an **Active repository** on GitHub (any stars, or a non-archived push within the past 12 months, regardless of language stack).

## Web Clearance (Class 9 and 42, Likelihood of Confusion, Search noise floor)

For every **Survivor** (and any promoted **Triage candidate**), run targeted web searches:

1. `"<name>" software OR cli OR developer OR app OR framework OR saas`
2. `"<name>" trademark OR USPTO OR "IP Australia" OR "class 9" OR "class 42"`

Evaluate four signals:

- **Nice Class 9 and 42 (hard cut):** Any active downloadable software, CLI, library, mobile app, developer tool, or SaaS using the same or confusingly similar mark is a hard cut.
- **Unrelated Nice classes (surface, do not hide):** A mark registered strictly in an unrelated physical class (for example Class 6 metal hardware or Class 25 footwear) does not automatically block Class 9/42 software, but often owns `.com` and adds SERP noise. Record it transparently on the **Finalist** card and advise an official IP Australia / USPTO Class 9+42 check before v1.
- **Likelihood of Confusion (sight, sound, meaning, autocorrect):** Check singular/plural forms (`pressbook` vs. *Pressbooks*), 1-2 character visual/phonetic neighbors (`plankway` vs. *Planyway*), and whether search engines autocorrect the word to a major developer tool (`tailband` -> *Tailwind*, `planestop` -> *Plane*). Cut serious neighbors.
- **Search noise floor (Googleability):** Grade the bare query `<name>`:
  - `Clean`: First page has no dominant commercial brand or mass-market term.
  - `Clean with .dev`: Bare word has non-software results (hardware, bird, tree), while `<name>.dev` or `<name> cli` separates cleanly.
  - `Noisy`: Bare word is drowned out by a massive consumer brand, slang term, or top-1000 common noun.

## RDAP Endpoints Used by the Bundled CLI

The bundled `product-naming screen` CLI checks domain availability over standardized RDAP (RFC 7482 / RFC 9082) using HTTP `GET` (and cancels response bodies immediately after reading status) rather than scraping brittle `whois` text:

- `.dev` and `.app`: Google Registry (`https://pubapi.registry.google/rdap/domain/<domain>`)
- `.com`: Verisign (`https://rdap.verisign.com/com/v1/domain/<domain>`)
- `.sh` and `.io`: Identity Digital (`https://rdap.identitydigital.services/rdap/domain/<domain>`)

HTTP `404` indicates available; HTTP `200` indicates registered; any other status is reported explicitly as `unknown` and never silently treated as available.
