---
name: taxonomy-design
description: Structure a glossary's vocabulary. Use when creating, renaming, auditing, or extending a glossary, or comparing naming metaphors.
---

# taxonomy-design

Pairs with `domain-modeling`: it finds and records terms during design; this skill owns the vocabulary's structure and audits. Entries use its `GLOSSARY-FORMAT.md`.

## Start

1. Identify the glossary contexts, readers, and requested operation. Follow `GLOSSARY-MAP.md` when present, and record files in scope plus unavailable owners.
2. Apply every rule below to the affected entries and their references. For an audit, read [audit.md](audit.md) before assigning readers. For a metaphor choice, read [metaphors.md](metaphors.md).
3. Return proposed changes with evidence and unresolved decisions. Edit only within authorized scope. After an edit, verify affected labels, cross-references, and caller references; a rename is complete when callers use the preferred term and former synonyms resolve through `_Avoid_`.

When a term becomes a property name or an allowed value, call the Skill tool with `frontmatter-design`.

## Rules

The entry heading (including an existing `**Term**:`) carries the preferred term; keep the current Markdown layout and fit scope notes and cross-references into the entry's prose. Rules follow ANSI/NISO Z39.19 and W3C SKOS; see [sources.md](sources.md) for per-rule citations.

- **R1 Preferred term.** Give each concept one preferred heading per language and context. Compare meanings as well as spellings to catch two terms for one concept, and choose from actual reader usage.
- **R2 Non-preferred terms.** List synonyms, casual names, and retired names under the target heading's `_Avoid_`. Qualify an ambiguous synonym. When a retirement split or changed the concept, record each replacement and its scope rather than claiming equivalence. Read an `_Avoid_` explanation before merging, because it may distinguish a neighbouring concept rather than declare a synonym.
- **R3 Homographs and overload.** Check headings, aliases, UI labels, and ordinary prose for one spelling doing several jobs. Prefer a natural compound or rename; otherwise qualify every conflicting sense. A single in-context meaning may stay unqualified if readers understand it, after checking other contexts.
- **R4 Scope note.** When meaning depends on context, add one sentence saying what is included and excluded (such as draft versus approved, or a reporting period versus weather). A qualifier identifies a sense; it does not replace the scope note.
- **R5 Hierarchy.** State each edge as "A is a kind of B" or "A is part of B", naming the other entry's term in both entries, and check the claim against both definitions. Preserve the relationship type along chains (a chapter is part of a volume, not a kind of volume), and keep particular instances distinct from kinds. When a part can belong to different kinds of whole, test whether a sideways reference fits better; multiple justified parents are valid when each edge's type stays explicit.
- **R6 Related terms.** Connect neighbouring concepts sideways with reciprocal "See also" references naming the other entry's term when their meanings imply each other without equivalence or hierarchy. Shared parentage alone does not require a reference.
- **R7 Hidden labels.** Keep observed misspellings and voice-transcription slips only in an authorized private glossary, pointing to the public preferred entry. Record observed slips, not guessed variants, and keep them separate from public `_Avoid_` synonyms.
- **R8 Glossary hygiene.** Keep the concept's meaning and boundary. Flag filenames, command options, algorithms, storage schemas, and execution recipes for the spec or implementation documentation owner; a link to that owner can stay.
- **R9 One owner.** For the same concept across several glossaries, keep one authoritative definition and link to it elsewhere; flag independent copies even when they agree. For different concepts sharing a spelling, qualify and scope them instead of merging.
- **R10 Metaphor fit.** Compare candidates on reader evidence, homographs, typed hierarchy, and fit across every intended context. Record uncertainty and reader tests before selecting a preferred vocabulary.

## Going deeper

- **Auditing a glossary:** see [audit.md](audit.md) for slicing, parallel slice and cross-glossary readers, and the merged defect table.
- **Comparing naming metaphors:** see [metaphors.md](metaphors.md) for the candidate table and reader test.
- **Worked entries:** see [examples.md](examples.md) for fictional entries showing R1 to R9 in `GLOSSARY-FORMAT.md`.
- **Standard citations:** see [sources.md](sources.md) for per-rule Z39.19 and SKOS references.
