# Audit procedure

Load the rules in [SKILL.md](SKILL.md) first. This procedure applies Z39.19 §§11.2.1–11.2.2's heuristic evaluation and consistency checks. Slicing, reader assignments, and the report shape are this skill's working method.

## Prepare the packet

1. Freeze the input revision or copies. List every admitted glossary, map, and supplied naming decision. Distinguish active definitions, proposed replacements, historical examples, and pointers. The newest accepted decision governs.
2. Number the original files' lines. Inventory each entry's preferred heading, language, context, meaning, `_Avoid_` labels, scope, links, and owner. Include uses in definitions, notes, examples, and replacement tables. Record known UI labels and caller uses from supplied material.
3. Slice large glossaries on entry boundaries, aiming for about 100–150 lines per slice. Keep an entry intact even if it exceeds that target. Record file and inclusive original line range for each slice. Check the union covers every entry once.
4. Assign one reader per slice plus one cross-glossary reader. Run slice readers in parallel when delegation is available. Give each reader the rules, shared decisions, context map, and its numbered input. Give the cross-glossary reader every inventory and full admitted files. Keep private labels with authorized readers only.

If delegation is unavailable, execute each slice role and the cross-glossary role as separate passes in the foreground. Report that these passes share a reader and are not independent parallel evidence. An unavailable or unfinished reader leaves a coverage gap.

Preparation ends when every entry has a slice owner and the cross-glossary reader has the complete admitted packet.

## Slice reader

1. Apply R1–R9 to every entry. Use R10 when the packet contains a metaphor choice. Mark each rule checked or not applicable, with a reason.
2. Read the whole slice as prose. Compare repeated ordinary words and UI labels with the inventory, not only headings. For every context-sensitive term, test two plausible interpretations. Follow referenced entries to check boundaries.
3. Test every stated relationship against both endpoint definitions. Name each hierarchy edge's type. Check inverse links, broken targets, mixed relationship chains, and unjustified sideways links. Review implied relationships in definitions as well as explicit links.
4. Compare synonyms by concept. Trace retired labels and replacement-table entries to a preferred heading's `_Avoid_`. A split retirement needs separate scoped targets. Record an unresolved target instead of inventing one.
5. Return evidence rows and a coverage receipt: original file ranges, entries read, R1–R10 results, references followed, unavailable targets, and close calls that passed. A receipt is complete only after every entry and rule is accounted for.

Use only the evidence in the admitted packet. A hypothetical interpretation becomes a question until the definitions or supplied usage demonstrate the conflict.

## Cross-glossary reader

1. Compare all headings and aliases by spelling and by meaning, including similar definitions with different labels. Trace owner links and maps. Classify each match as one concept, different scoped concepts, an explicit pointer, or a proposed replacement.
2. Compare ordinary uses of reserved terms across the entire packet. Find unqualified overload, repeated UI labels with different jobs, stale assumptions, and residual retired words in prose.
3. Follow relationships across slice and glossary boundaries. Check reciprocal links, hierarchy types, loops, and missing scopes at context transitions. Judge a loop by the asserted meanings, not by SKOS syntax alone.
4. Check shared definitions against their owners and the newest accepted decision. Do not mistake a proposed replacement for a second live owner. An unavailable owner is an unverified comparison, not a proven duplicate.
5. Return the same evidence rows and coverage receipt as slice readers. Include every glossary pair compared and every cross-boundary reference followed.

Cross-glossary work ends when every candidate match and cross-boundary reference has a disposition. Exact spelling matches alone cannot prove duplicate ownership.

## Merge and verify

1. Merge all readers' rows into this one table. Preserve each original file and line, including both endpoints of a conflict. Combine duplicate reports of the same defect while retaining distinct defects in one entry.

| Class and rule | File:line and conflicting File:line | Evidence | Consequence | Smallest proposed correction | Status |
| --- | --- | --- | --- | --- | --- |
| Scope note, R4 | `fictional/GLOSSARY.md:12` | The term covers both draft and approved states without a boundary. | Readers disagree about which state the label denotes. | Add one scope sentence after the owner settles the boundary. | Confirmed |

2. Recheck each row against the original input and its cited rule. Separate confirmed defects, questions, and passed close calls. If prioritization is required, give every confirmed finding a priority under the active review policy.
3. Return the merged table, reader coverage, unavailable sources, and unresolved questions. A clean table with missing coverage is incomplete. Report which requested rule checks could not run.
4. For authorized fixes, rerun the affected slice and cross-glossary checks after editing. Verify headings, `_Avoid_` targets, scope notes, and links without changing the glossary format.

## Evaluate the skill

Use a fictional or authorized held-out packet with a defect key hidden from readers. Freeze the packet and skill version for each run. Match findings to keyed defects by meaning and evidence. Count caught, missed, and false findings separately. Keep unkeyed real findings apart for adjudication.

For a comparison, give the same packet and task to independent readers with no skill, domain-modeling alone, and both skills. Compare real defects caught and false findings. A self-audit prototype tests the procedure; it does not establish a blind comparison or a fresh plugin load. These evaluation criteria apply Z39.19 §§11.2.1–11.2.2.
