---
name: frontmatter-design
description: Design, extend or audit front matter for Markdown notes in a wiki, vault or docs site.
disable-model-invocation: true
---

# Frontmatter Design

Use the **Markdown database pattern**: a file is a record, its properties are columns, a folder is a table, a saved view is a query.
Compose with `domain-modeling` and `taxonomy-design`. Consume their decisions. Own the keys, types, layers, order, values and validation.
Read [references/sources.md](references/sources.md) for source details, consumer mappings or pitfalls. This skill's rules win where they differ from a lens.

## Rules

Before naming a property or listing its allowed values, call the Skill tool with `taxonomy-design`: names and values are preferred terms, and their synonyms stay under `_Avoid_` in the glossary.

- **Define the schema.** Record each key's type, layer, requiredness, allowed values, default, order and writer. Extend the schema only for a real record need.

- **Use three layers.** Keep shared fields in the lowest layer that needs them. The consumer defines each layer's keys and order.
  - Base: fields every record requires, in a fixed order (for example, a notes vault might use `summary`, `created` and `tags`).
  - Family: fields shared by one record family, kept out of the base layer.
  - Type or archetype: extras needed by one type or archetype. Keep them out of unrelated records.

- **Bind types to names.** One property name has one type across the vault. Use native values and lists, not comma-separated strings. Reserve the Tags type for `tags`. ([Obsidian Help, Properties: Property types, List and Tags](references/sources.md#obsidian-help-properties).)

- **Keep names stable.** Use `snake_case` for owned keys. Put display names in views. Preserve consumer-reserved names and meanings. Hugo custom fields go under `params`; its `type` is reserved and its `aliases` are redirects. ([Hugo, Front matter: Fields and Parameters](references/sources.md#hugo-front-matter); [Obsidian Help, Properties: Default properties and Deprecated properties](references/sources.md#obsidian-help-properties).)

- **Keep one field per concept.** Store a combined display value (for example, `next_time: "2026-12-04 · Weekend together"`) as one text field. Do not split it into two half-fields or bind it as a date. Use unique keys. ([Obsidian Help, Properties: Property format](references/sources.md#obsidian-help-properties).)

- **Store pointers.** Reference external contact details through a pointer field (for example, `source_ref: "contacts:id"`), never copied phone numbers or email addresses. Keep long prose in the body. Properties hold small values. ([Obsidian Help, Properties: Not supported](references/sources.md#obsidian-help-properties).)

- **Omit empty optional fields.** Absence is not `null`, an empty string or an empty list. Required base fields still exist. Fix key order in the schema: base, family, then type or archetype extras. Keep each layer's order stable.

- **Default shared values.** Use Jekyll defaults or Hugo cascade where that consumer resolves them. Override only differences. Keep required base fields explicit when a consumer does not resolve inherited defaults. Obsidian template merging is not inheritance. ([Jekyll, Front Matter: Don't repeat yourself](references/sources.md#jekyll-front-matter); [Hugo, Front matter: Cascade](references/sources.md#hugo-front-matter); [Obsidian Help, Properties: Templates](references/sources.md#obsidian-help-properties).)

- **Write portable YAML.** Put `---` at the very start, with no BOM or leading content. Use spaces, not tabs. Quote text containing `: `, internal links and ambiguous YAML literals. Use ISO dates and date-times. Make the timezone explicit for exported instants. ([Jekyll, Front Matter: opening guidance and UTF-8 Character Encoding Warning](references/sources.md#jekyll-front-matter); [Obsidian Help, Properties: Text, List, Date and Date & time](references/sources.md#obsidian-help-properties); [Hugo, Front matter: Overview and Dates](references/sources.md#hugo-front-matter).)

- **Keep one title.** Omit an H1 that repeats the title. Require a `title` property only when the consumer needs it.

- **Let commands write generated fields.** Keep rebuild times and machine-only booleans out of note front matter. Commands compute and write plain values without overwriting human-authored sections. Views only filter.

- **Validate before merge.** Parse YAML and check the schema, required fields, name-bound types, allowed values, pointers, dates and order. Check reserved names and resolved defaults for each consumer. Check that generated writes preserve human-authored sections. Fix failures before merge.

## Gotchas

- Anything before the opening `---` (a BOM, a blank line) and the block is read as body text.
- A colon followed by a space inside an unquoted value breaks the YAML. Quote it.
- One name, one type, vault-wide: `status` cannot be text in one note and a list in another.
- Lists are YAML lists, never comma-separated strings.
- Hugo reserves `type`, and its `aliases` means redirects. Do not reuse either for your own meaning.
- A combined display value (for example, `"2026-12-04 · Weekend together"`) is text, not a date. Do not bind it to a date type.

The full list, with sources, is under Pitfalls in [references/sources.md](references/sources.md#pitfalls).

## Audit

- [ ] Each key has one concept, type, layer and writer.
- [ ] Base fields exist. Optional blanks and repeated shared values are gone.
- [ ] Names, order, pointers, quoting, dates and reserved meanings match the schema.
- [ ] Generated fields come from commands. The title and human-authored sections are intact.
- [ ] Schema validation and consumer checks pass before merge.
