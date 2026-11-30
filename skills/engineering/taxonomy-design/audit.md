# Audit procedure

Load the rules in [SKILL.md](SKILL.md) first. Applies Z39.19 §§11.2.1 to 11.2.2 heuristic evaluation and consistency checks across sliced readers and a cross-glossary pass.

## Prepare the packet

1. Freeze the input revision or copies. List every admitted glossary, map, and supplied naming decision. Distinguish active definitions, proposed replacements, historical examples, and pointers; the newest accepted decision governs.
2. Number the original lines. Inventory each entry's preferred heading, language, context, meaning, `_Avoid_` labels, scope, cross-references, and owner, including uses in definitions, notes, examples, and replacement tables. Record known UI labels and caller uses from supplied material.
3. Slice large glossaries on entry boundaries, aiming for 100 to 150 lines per slice, keeping every entry intact. Record the file and inclusive original line range for each slice, and verify the union covers every entry once.
4. Assign one reader per slice plus one cross-glossary reader, running slice readers in parallel when delegation is available. Give each reader the rules, shared decisions, context map, and its numbered input; give the cross-glossary reader every inventory and full admitted files. Keep private labels with authorized readers only.

If delegation is unavailable, run each slice role and the cross-glossary role as separate foreground passes, and report that they share a reader and are not independent parallel evidence. An unavailable or unfinished reader leaves a coverage gap.

Preparation ends when every entry has a slice owner and the cross-glossary reader has the complete admitted packet.

## Slice reader

1. Apply R1 to R9 to every entry, plus R10 when the packet contains a metaphor choice. Mark each rule checked or not applicable, with a reason.
2. Read the whole slice as prose. Compare repeated ordinary words and UI labels against the inventory, not only headings. Test two plausible interpretations for every context-sensitive term, and follow referenced entries to check boundaries.
3. Test every stated and implied relationship against both endpoint definitions. Name each hierarchy edge's type, and check inverse references, broken targets, mixed chains, and unjustified sideways references.
4. Compare synonyms by concept. Trace retired labels and replacement-table entries to a preferred heading's `_Avoid_`. Give split retirements separate scoped targets, and record unresolved targets instead of inventing them.
5. Return evidence rows and a coverage receipt: original file ranges, entries read, R1 to R10 results, references followed, unavailable targets, and close calls that passed.

Use only evidence in the admitted packet. A hypothetical interpretation stays a question until definitions or supplied usage show the conflict.

## Cross-glossary reader

1. Compare all headings and aliases by spelling and meaning, including similar definitions with different labels. Trace owner links and maps, classifying each match as one concept, different scoped concepts, an explicit pointer, or a proposed replacement.
2. Compare ordinary uses of reserved terms across the packet to catch unqualified overload, repeated UI labels with different jobs, stale assumptions, and residual retired words in prose.
3. Follow relationships across slice and glossary boundaries. Check reciprocal references, hierarchy types, loops (judged by asserted meanings, not syntax alone), and missing scopes at context transitions.
4. Check shared definitions against their owners and the newest accepted decision. Do not mistake a proposed replacement for a second live owner; an unavailable owner is an unverified comparison, not a proven duplicate.
5. Return the same evidence rows and coverage receipt as slice readers, including every glossary pair compared and every cross-boundary reference followed.

Cross-glossary work ends when every candidate match and cross-boundary reference has a disposition. Exact spelling matches alone do not prove duplicate ownership.

## Merge and verify

1. Merge all readers' rows into one table. Preserve each original file and line, including both endpoints of a conflict, and combine duplicate reports of the same defect while keeping distinct defects in one entry.

| Class and rule | File:line and conflicting File:line | Evidence | Consequence | Smallest proposed correction | Status |
| --- | --- | --- | --- | --- | --- |
| Scope note, R4 | `fictional/GLOSSARY.md:12` | The term covers both draft and approved states without a boundary. | Readers disagree about which state the label denotes. | Add one scope sentence after the owner settles the boundary. | Confirmed |

2. Recheck each row against the original input and its cited rule. Separate confirmed defects, questions, and passed close calls, and prioritize confirmed findings if the active review policy requires it.
3. Return the merged table, reader coverage, unavailable sources, and unresolved questions. Report any requested rule checks that could not run; a clean table with missing coverage is incomplete.
4. For authorized fixes, rerun the affected slice and cross-glossary checks after editing, verifying headings, `_Avoid_` targets, scope notes, and cross-references without changing the glossary format.

An audit is complete when every entry has a reader, every rule has a checked or not-applicable result, all cross-context comparisons reach one merged defect table, and unavailable files or unresolved interpretations are reported as coverage gaps.
