---
name: frontmatter-design
description: Design, extend or audit front matter for Markdown notes in a wiki, vault or docs site.
---

# Frontmatter Design

Use the **Markdown database pattern**: a file is a record, its properties are columns, a folder is a table, a saved view is a query.
Compose with `domain-modeling` and `taxonomy-design`. Consume their decisions. Own the keys, types, layers, order, values and validation.
Read [references/sources.md](references/sources.md) for source details, consumer mappings or pitfalls. Owner decisions win over the lenses.

## Rules

- **Define the schema.** Record each key's type, layer, requiredness, allowed values, default, order and writer. Extend the schema only for a real record need.

- **Use three layers.** Keep shared fields in the lowest layer that needs them.
  - Base: `family` (text), `summary` (text), `created` (date), `tags` (Tags list). Every record has these, in this order.
  - Family: fields from the consumer's family table. A person's fields do not become base fields.
  - Type or archetype: extras needed by that type or archetype. Keep them out of unrelated records.

- **Bind types to names.** One property name has one type across the vault. Use native values and lists, not comma-separated strings. Reserve the Tags type for `tags`. ([Obsidian Help, Properties: Property types, List and Tags](references/sources.md#obsidian-help-properties).)

- **Keep names stable.** Use `snake_case` for owned keys. Put display names in views. Preserve consumer-reserved names and meanings. Hugo custom fields go under `params`; its `type` is reserved and its `aliases` are redirects. ([Hugo, Front matter: Fields and Parameters](references/sources.md#hugo-front-matter); [Obsidian Help, Properties: Default properties and Deprecated properties](references/sources.md#obsidian-help-properties).)

- **Keep one field per concept.** Store `next_time: "2026-12-04 · Weekend together"` as text when it is one display concept. Do not split it into two half-fields or bind it as a date. Use unique keys. ([Obsidian Help, Properties: Property format](references/sources.md#obsidian-help-properties), plus the owner decision.)

- **Store pointers.** `contact_sources` holds `<prefix>:<identifier>` values, never copied phone numbers or email addresses. Keep long prose in the body. Properties hold small values. ([Obsidian Help, Properties: Not supported](references/sources.md#obsidian-help-properties), plus the owner decision.)

- **Omit empty optional fields.** Absence is not `null`, an empty string or an empty list. Required base fields still exist. Fix key order in the schema: base, family, then type or archetype extras. Keep each layer's order stable.

- **Default shared values.** Use Jekyll defaults or Hugo cascade where that consumer resolves them. Override only differences. Keep all four base fields explicit for the core wiki tool. Obsidian template merging is not inheritance. ([Jekyll, Front Matter: Don't repeat yourself](references/sources.md#jekyll-front-matter); [Hugo, Front matter: Cascade](references/sources.md#hugo-front-matter); [Obsidian Help, Properties: Templates](references/sources.md#obsidian-help-properties).)

- **Write portable YAML.** Put `---` at the very start, with no BOM or leading content. Use spaces, not tabs. Quote text containing `: `, internal links and ambiguous YAML literals. Use ISO dates and date-times. Make the timezone explicit for exported instants. ([Jekyll, Front Matter: opening guidance and UTF-8 Character Encoding Warning](references/sources.md#jekyll-front-matter); [Obsidian Help, Properties: Text, List, Date and Date & time](references/sources.md#obsidian-help-properties); [Hugo, Front matter: Overview and Dates](references/sources.md#hugo-front-matter).)

- **Keep one title.** Omit an H1 that repeats the title. A `title` property is not an extra base requirement.

- **Let commands write generated fields.** Keep rebuild times and machine-only booleans out of note front matter. Commands compute and write plain values. Views only filter. People edit only their own free section.

- **Validate before merge.** Parse YAML and check the schema, required fields, name-bound types, allowed values, pointers, dates and order. Check reserved names and resolved defaults for each consumer. Check that generated writes preserve the person's free section. Fix failures before merge.

## Gotchas

- Anything before the opening `---` (a BOM, a blank line) and the block is read as body text.
- `: ` inside an unquoted value breaks the YAML. Quote it.
- One name, one type, vault-wide: `status` cannot be text in one note and a list in another.
- Lists are YAML lists, never comma-separated strings.
- Hugo reserves `type`, and its `aliases` means redirects. Do not reuse either for your own meaning.
- `next_time: "2026-12-04 · Weekend together"` is text, not a date. Do not bind it to a date type.

The full list, with sources, is under Pitfalls in [references/sources.md](references/sources.md#pitfalls).

## Audit

- [ ] Each key has one concept, type, layer and writer.
- [ ] Base fields exist. Optional blanks and repeated shared values are gone.
- [ ] Names, order, pointers, quoting, dates and reserved meanings match the schema.
- [ ] Generated fields come from commands. The title and free section are intact.
- [ ] Schema validation and consumer checks pass before merge.
