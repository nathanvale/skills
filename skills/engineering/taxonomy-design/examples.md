# Fictional worked examples

These snippets use domain-modeling's existing entry shape. Apply the rules in [SKILL.md](SKILL.md); the snippets illustrate them rather than introduce new rules.

## Two labels for one concept

Before, Fingerprint and Seal both name a value that identifies unchanged snapshot content. Two preferred entries obscure equivalence.

After selecting the preferred term with readers:

```markdown
**Fingerprint**:
A value identifying a snapshot's content for comparison with another snapshot.
_Avoid_: Seal
```

The `_Avoid_` placement directs Seal to Fingerprint (R1–R2). If the two values instead identify different objects, keep both concepts and scope them. A matching algorithm alone does not establish equivalence.

## Scope and hierarchy

```markdown
**Chapter**:
A periodic snapshot belonging to a [Volume](#volume).
Here Chapter means an approved snapshot; an unapproved candidate is a chapter draft.
_Avoid_: Episode (periodic snapshot)

**Volume**:
An annual collection containing [Chapters](#chapter).
```

Chapter is part of Volume (R5). The second sentence supplies a scope note (R4). It does not prescribe a schedule or approval algorithm.

## Separate a related concept

```markdown
**Invoice**:
A request for payment after delivery; see also [Payment](#payment).
_Avoid_: Bill

**Payment**:
A transfer of funds that settles an obligation; see also [Invoice](#invoice).
```

These concepts are related (R6), not synonyms or kinds of each other. The reciprocal links preserve that distinction.

## Hidden label in private material

In an authorized private glossary only:

```markdown
**Chapter**:
See the [public Chapter entry](../GLOSSARY.md#chapter) for its meaning.
Known hidden label: “chaptar”, observed in a fictional transcription.
```

Keep the slip out of public headings and `_Avoid_` (R7). The private pointer uses the public owner instead of copying its definition (R9).
