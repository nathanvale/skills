---
name: taxonomy-design
description: Structure a glossary's vocabulary. Use when creating, renaming, auditing, or extending a glossary, or comparing naming metaphors.
---

# taxonomy-design

domain-modeling finds and records terms during design. taxonomy-design owns the vocabulary's structure and audits. Invoke `mattpocock-skills:domain-modeling` for concept discovery, glossary recording, and design decisions. Read its `GLOSSARY-FORMAT.md` when writing entries. Keep that skill and format at their existing owner.

## Start

1. Identify the glossary contexts, readers, and requested operation. Follow `GLOSSARY-MAP.md` when present. Record the files in scope and any unavailable owners.
2. Apply every rule below to the affected entries and their references. For an audit, load [audit.md](audit.md) before assigning readers. For a metaphor choice, load [metaphors.md](metaphors.md).
3. Return proposed changes with evidence and unresolved decisions. Edit only within the user's authorized scope. A rename is complete when affected callers use the preferred term and its former synonyms resolve through `_Avoid_`.

## Rules in the existing format

The entry heading, including an existing `**Term**:` heading, carries the preferred term. Keep the current Markdown layout. Relationship links and scope notes fit in the entry's existing prose. The mappings below apply the standards to a project glossary; they require no RDF or new fields.

| Rule | Apply it in the entry | Source |
| --- | --- | --- |
| R1 Preferred term | Give each concept exactly one preferred heading per language and context. Compare meanings as well as spellings to find two terms for one concept. Choose using actual reader usage. | Z39.19 §§5.3.2, 5.3.5; `skos:prefLabel` S14 |
| R2 Non-preferred terms | Put synonyms, casual names, and retired names under the target heading's `_Avoid_`. That placement points to the preferred term. Qualify an ambiguous synonym. If a retirement split or changed the concept, record the distinct replacements and their scopes rather than claiming equivalence. | Z39.19 §§8.2, 6.2.1(h), 6.2.3, 11.3.2.1; `skos:altLabel` |
| R3 Homographs and overload | Check headings, aliases, UI labels, and ordinary prose for one spelling doing several jobs. Prefer a natural compound or rename; otherwise qualify every conflicting sense. A single in-context meaning may stay unqualified if readers understand it. Check other contexts before assuming that exception. | Z39.19 §§5.3.1, 6.2.1(a–c); `skos:prefLabel` |
| R4 Scope note | When meaning depends on context, add one sentence saying what is included and excluded, such as draft versus approved or a reporting period versus weather. A qualifier identifies a sense; it does not replace the scope note. | Z39.19 §§6.2.2, 6.2.1(g); `skos:scopeNote` |
| R5 Hierarchy | State each edge as “A is a kind of B” or “A is part of B”, with links in both entries. Check the claim against the definitions. Preserve the relationship type along chains; a chapter is part of a volume, not a kind of volume. A particular instance is distinct from a kind. | Z39.19 §§8.3.1–8.3.4; `skos:broader`, `skos:narrower` |
| R6 Related terms | Link neighbouring concepts sideways when their meanings imply each other without equivalence or hierarchy. Add reciprocal “See also” links. Shared parentage alone does not require a link. | Z39.19 §§8.4, 8.4.1.2; `skos:related` S23, S27 |
| R7 Hidden labels | Keep known misspellings and voice-transcription slips only in an authorized private glossary, pointing to the public preferred entry. Record observed slips, not guessed variants. Keep them separate from public `_Avoid_` synonyms. SKOS hides labels from display; private storage is this skill's additional policy. | `skos:hiddenLabel`, lexical labels §5.1, S13 |
| R8 Glossary hygiene | Keep the concept's meaning and boundary. Flag filenames, command options, algorithms, storage schemas, and execution recipes for the existing spec or implementation documentation owner. A link to that owner can stay. This applies domain-modeling's glossary boundary, not a general SKOS prohibition on technical subjects. | Z39.19 §§6.2, 6.2.2; `skos:scopeNote`; domain-modeling, “Update GLOSSARY.md inline” |
| R9 One owner | For the same concept in several glossaries, keep one authoritative definition and link to it elsewhere. Flag independent copies even when they agree. For different concepts sharing a spelling, qualify and scope them instead of merging. This is the project's ownership policy applied to vocabulary interoperability. | Z39.19 §§10.9, 11.1.1; `skos:prefLabel`, `skos:scopeNote` |
| R10 Metaphor fit | Compare candidates using reader evidence, homographs, typed hierarchy, and fit in every intended context. Record uncertainty and reader tests before selecting a preferred vocabulary. | Z39.19 §§5.3.5, 6.2.1, 8.3, 11.2.1 |

An `_Avoid_` explanation can distinguish a neighbouring concept instead of declaring a synonym. Read the explanation before merging concepts. Z39.19 §8.2 requires equivalence; `skos:altLabel` does not make every rejected word equivalent.

For parts that can belong to different kinds of whole, test whether a sideways relationship is more accurate than a part hierarchy. Z39.19 §8.3.3.2 covers this case. Multiple justified parents are valid; the relationship type must stay explicit (§8.3.4).

## Completion

For an audit, every entry has a reader, every rule has a checked or not-applicable result, and all cross-context comparisons reach one merged defect table. Report unavailable files and unresolved interpretations as coverage gaps. For an edit, verify the affected labels, links, and caller references after applying it. For fictional worked cases, load [examples.md](examples.md).

## Sources

- ANSI/NISO Z39.19-2005 (R2010), *Guidelines for the Construction, Format, and Management of Monolingual Controlled Vocabularies*. Section numbers above identify the supporting passages.
- [W3C SKOS Reference](https://www.w3.org/TR/skos-reference/), 18 August 2009. Property names above identify the mappings. SKOS's label constraints alone do not enforce unique words across different concepts.
- Heather Hedden, *The Accidental Taxonomist*, third edition, is further reading on controlled vocabulary design. The rules use the standards cited above; no unverified passage or page number from the book is required.
