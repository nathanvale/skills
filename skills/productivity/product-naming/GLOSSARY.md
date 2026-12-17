# Product Naming

Domain vocabulary for naming developer products from repository architecture, screening collisions across registries and domains, and delivering in-situ finalist comparisons.

## Language

### Strategy and exploration

**Naming brief**:
The one-page positioning document grounded in a repository's real ADRs, non-goals, phonetic targets, and in-situ surfaces before any **Name candidate** is generated.
_Avoid_: Brief (bare), brand spec, prompt summary

**Brand architecture**:
The classification of every companion repository and package into core product, official adapters and kits, reference starters, or unbranded consumer instances before choosing a name.
_Avoid_: Repo map, naming hierarchy

**Territory**:
One of four distinct conceptual domains explored during divergence so a person can pick a brand direction before picking an individual word. Each Territory is tagged with its Abercrombie Scale band (`Suggestive`, `Arbitrary`, or `Fanciful`).
_Avoid_: Semantic field, theme, bucket

**Name candidate**:
One lowercase ASCII word generated inside a **Territory** and entered into the **Knockout screen**. Not to be confused with the Skills plugin's `Candidate` (a retro signature below threshold).
_Avoid_: Candidate (bare), candidate word, raw name

### Screening funnel and outcomes

**Knockout screen**:
The automated availability pass that tests each **Name candidate** across local binaries, Homebrew, package registries, GitHub accounts and repositories, and RDAP domains before manual web clearance.
_Avoid_: Availability scan, collision sweep

**Knockout check**:
One individual collision test inside the **Knockout screen**, such as a `PATH` binary check, a **Similar-name variant** check, a GitHub account check, or a Nice Class 9 and 42 web check. Not to be confused with the Skills plugin's `Gate` (a repository fitness function).
_Avoid_: Gate, hard gate, check (bare)

**Similar-name variant**:
A punctuation-split sibling (`-`, `_`, or `.`) derived from a **Name candidate** of length six or more to test npm's similar-name collision rule.
_Avoid_: Punctuation variant, npm variant

**Preliminary pass**:
A **Name candidate** that clears local `PATH`, Homebrew, `man(1)`, primary registry, **Similar-name variant**, and GitHub account checks and therefore advances to full enrichment (GitHub exact-name repositories, secondary registries, and RDAP). A Preliminary pass is an intermediate stage, not yet a **Survivor** or a **Finalist**.
_Avoid_: Fast-pass survivor, shortlist (for automated pass)

**Screen outcome**:
The four-way classification (`survivor`, `triage`, `needs-recheck`, or `cut`) assigned to a **Name candidate** after the **Knockout screen**. Not to be confused with the Skills plugin's `Verdict` (eval trial evaluation in `@repo/use-records`).
_Avoid_: Verdict, knockout verdict, grade

**Survivor**:
A **Name candidate** whose **Screen outcome** is `survivor`, having cleared every automated **Knockout check** across local binaries, primary and secondary registries, and GitHub without rate limits or errors. See also **Preliminary pass** and **Finalist**.
_Avoid_: Clean survivor, winner

**Triage candidate**:
A **Name candidate** whose **Screen outcome** is `triage`: clear on every hard **Knockout check**, with only a soft signal such as an **Inactive repository** on GitHub or a secondary-registry-only hit requiring manual context review.
_Avoid_: Soft cut, borderline candidate

**Needs-recheck**:
A **Name candidate** whose **Screen outcome** is `needs-recheck` because a primary registry or GitHub **Knockout check** returned a rate limit or transient error rather than a clear free or taken answer.
_Avoid_: Throttled candidate, retry item

**Cut**:
A **Name candidate** whose **Screen outcome** is `cut` due to a hard collision on `PATH`, `man(1)`, Homebrew, primary registry, **Similar-name variant**, GitHub account, or an **Active repository** on GitHub.
_Avoid_: Rejected, eliminated, dropped

**Active repository**:
An exact-name GitHub repository that is not archived and either holds at least one star or received a push within the past 12 months. In the automated **Knockout screen**, any Active repository triggers **Cut** regardless of language stack; manual web clearance still reviews stack context for **Triage candidate**s. See also **Inactive repository**.
_Avoid_: Live repo, occupied repo

**Inactive repository**:
An exact-name GitHub repository that is archived or has zero stars with no push in the past 12 months. In the automated **Knockout screen**, an Inactive repository without other hard collisions routes the **Name candidate** to **Triage candidate** rather than **Cut**. See also **Active repository**.
_Avoid_: Stale repo, dead repo

### Clearance and delivery

**CarPlay test**:
The spoken-spelling check requiring that a **Name candidate** heard once aloud at highway speed has one obvious English spelling on the first try.
_Avoid_: Radio test, spelling test

**Disaster check**:
The spoken awkwardness and cross-language check ensuring a **Name candidate** carries no unintended profanity, anatomical pun, or embarrassing meaning in major languages.
_Avoid_: Snicker test, audio-snicker check

**Search noise floor**:
The Googleability grade (`Clean`, `Clean with .dev`, or `Noisy`) measuring how strongly existing commercial brands or common nouns drown out the bare query for a **Name candidate**.
_Avoid_: SERP noise, SEO difficulty

**Finalist**:
A **Survivor** (or manually promoted **Triage candidate**) that also passes manual Nice Class 9 and 42 web clearance, the **CarPlay test**, and the **Disaster check**, and is presented in-situ grouped by **Territory**. A Finalist is part of the Top 8 to 10 showcase, before narrowing to Top 3.
_Avoid_: Shortlist candidate, top pick

**Claim playbook**:
The ordered defensive registration and repository rename checklist delivered once a person locks one winning name from the Top 3.
_Avoid_: Launch checklist, registration plan
