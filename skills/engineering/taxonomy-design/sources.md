# Sources

- ANSI/NISO Z39.19-2005 (R2010), *Guidelines for the Construction, Format, and Management of Monolingual Controlled Vocabularies*.
- [W3C SKOS Reference](https://www.w3.org/TR/skos-reference/), 18 August 2009. SKOS's label constraints alone do not enforce unique words across different concepts.
- Heather Hedden, *The Accidental Taxonomist*, third edition.

## Rule citations

- **R1 Preferred term:** Z39.19 §§5.3.2, 5.3.5; `skos:prefLabel` S14
- **R2 Non-preferred terms:** Z39.19 §§8.2, 6.2.1(h), 6.2.3, 11.3.2.1; `skos:altLabel`
- **R3 Homographs and overload:** Z39.19 §§5.3.1, 6.2.1(a to c)
- **R4 Scope note:** Z39.19 §§6.2.2, 6.2.1(g); `skos:scopeNote`
- **R5 Hierarchy:** Z39.19 §§8.3.1 to 8.3.4; `skos:broader`, `skos:narrower`
- **R6 Related terms:** Z39.19 §§8.4, 8.4.1.2; `skos:related` S23, S27
- **R7 Hidden labels:** `skos:hiddenLabel`, lexical labels §5.1, S13
- **R8 Glossary hygiene:** domain-modeling's glossary boundary (`SKILL.md`, "Update GLOSSARY.md inline", and `GLOSSARY-FORMAT.md`, "Rules")
- **R9 One owner:** Project policy (one authoritative owner per concept); Z39.19 §11.1.1 (avoiding duplicate vocabularies) and §10.9 (cross-vocabulary relationships); SKOS §4 (concept schemes) and §10 (cross-scheme mapping properties)
- **R10 Metaphor fit:** Z39.19 §§5.3.5, 6.2.1, 8.3, 11.2.1
