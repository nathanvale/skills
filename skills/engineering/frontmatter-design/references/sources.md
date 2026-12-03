# Sources

Checked on 30 Nov 2026. This skill's rules draw on Jekyll, Hugo and Obsidian Help documentation. Where a rule reflects a design choice not covered by those lenses, this skill's rule applies.

## Jekyll, Front Matter

[Front Matter](https://jekyllrb.com/docs/front-matter/).

- **Opening guidance.** Valid YAML sits between `---` delimiters at the very start. A file with this block is processed by Jekyll.
- **UTF-8 Character Encoding Warning.** A BOM can break processing.
- **Predefined Global Variables.** `layout`, `permalink` and `published` have engine meanings. `published: false` suppresses publication.
- **Render Posts Marked As Unpublished.** `--unpublished` includes suppressed content in a preview.
- **Custom Variables.** Custom fields are available as `page.<key>`.
- **Predefined Variables for Posts.** `date` affects sorting. Jekyll accepts optional time and offset components. `categories` and `tags` accept lists or space-separated strings.
- **Don't repeat yourself.** Configuration defaults supply shared predefined or custom values. Files override only differences.

Apply the YAML envelope and defaults. Jekyll's empty-block support does not relax a consumer's required base fields. Use YAML lists even though Jekyll also accepts space-separated tags.

## Hugo, Front matter

[Front matter](https://gohugo.io/content-management/front-matter/).

- **Overview.** Delimiters select YAML, TOML or JSON. Values support booleans, numbers, strings, arrays and maps.
- **Fields.** Native field names are reserved. `type` controls content type and template selection. `aliases` contains redirect paths. `summary` and `description` have different meanings. Preserve engine spelling such as `linkTitle`, `lastmod` and `publishDate`.
- **Parameters.** Custom fields belong under `params`.
- **Taxonomies.** Declare taxonomy mappings in configuration. Content supplies arrays of terms. Terms can collide after punctuation is removed from their URLs.
- **Cascade.** Branch pages or configuration pass values to descendants. A page's own value wins. A closer ancestor wins over a farther one. Earlier matching cascade entries win over later ones.
- **Dates.** Use a parsable date or date-time. An explicit offset wins. Without one, Hugo uses configured `timeZone`, then `Etc/UTC`.

Use YAML for the shared note format. Keep owned keys in `snake_case`. Preserve reserved spelling at the Hugo boundary. Map custom note fields into `params` during export. Flat Obsidian properties and nested Hugo parameters are different consumer shapes. Do not add a second editable copy to the note.

Do not map note synonyms into Hugo `aliases`. Consume the vocabulary decisions from `taxonomy-design`; this skill only defines their property storage and checks accepted values. Keep machine-only state outside note front matter, even though Hugo supports native flags such as `draft`.

## Obsidian Help, Properties

[Properties](https://help.obsidian.md/properties). The page's published Markdown was read to check the sections below.

- **Property types.** Text, list, number, checkbox, date, date and time, and Tags are supported. A type is bound to a property name across the whole vault.
- **Property format.** YAML is stored at the top. Every key must be unique. Obsidian does not require a key order.
- **Text and List.** Text is a single line. Text does not render Markdown. Internal links must be quoted in both text and lists.
- **Number and Checkbox.** Numbers are literals, not expressions. Checkbox values are `true` or `false`.
- **Date and Date & time.** Stored forms are `YYYY-MM-DD` and `YYYY-MM-DDTHH:mm:ss`. The date picker can display the operating system's local format.
- **Tags.** The Tags type is exclusive to `tags`. Values are a list.
- **Templates.** Inserting a template adds and merges properties with those already present. This does not supply live inherited defaults.
- **Not supported.** Nested properties lack normal property-editor support. Markdown in properties is intentionally unsupported. Properties are small, atomic values.
- **JSON properties.** JSON properties are read and saved as YAML.
- **Default properties and Properties for Obsidian Publish.** `tags`, `aliases` and `cssclasses` are list-backed defaults. Publish uses `publish`, `permalink`, `description`, `image` and `cover`.
- **Deprecated properties.** Replace `tag`, `alias` and `cssclass` with their plural forms.

Use a flat note schema and one type per name. Fixed key order, omitted empty optional fields and excluded machine-only booleans are this skill's rules, not Obsidian requirements. Keep a combined display value (for example, `"2026-12-04 · Weekend together"`) as text; a date prefix does not make the whole value a date.

## Rule trace

| Skill rule | Authority and application |
| --- | --- |
| Markdown database pattern | This skill's vocabulary: file = record, properties = columns, folder = table, saved view = query. The lenses do not define this model. |
| Composition and schema ownership | This skill's boundary. Consume `domain-modeling` and `taxonomy-design` outputs; define keys, types, layers, order, values and validation here. |
| Define the schema | This skill's rule; the lenses do not require a formal field contract. Recording requiredness, values, defaults, order and writers makes front matter checkable. |
| Three layers and base order | This skill's rule; the lenses do not define schema layers. Each consumer defines its base, family and type or archetype fields in a fixed order. Obsidian Help, Properties: Property types and Tags guide field types. |
| Types bound to names and real lists | Obsidian Help, Properties: Property types, List and Tags. Hugo, Front matter: Overview confirms native values. Comma-separated strings are rejected by this skill's rule even where Jekyll accepts space-separated tags. |
| Stable keys, view labels and reserved meanings | `snake_case` keys and view-side display labels are this skill's rule. Hugo, Front matter: Fields and Parameters require reserved names and `params`. Obsidian Help, Properties: Default properties and Deprecated properties identify native names. |
| One field per concept | Keeping a combined display value as text is this skill's rule. Obsidian Help, Properties: Property format requires unique keys. Obsidian's atomic-value guidance does not require splitting one display concept into two half-fields. |
| Pointers and small values | Storing pointers instead of copied contact details is this skill's rule; the lenses do not cover privacy pointers. Obsidian Help, Properties: Not supported keeps long Markdown in the body. |
| Omit optional blanks and fix order | This skill's rule. Obsidian Help, Properties: Property format permits any order; this skill requires a stable one and omits empty optional fields while keeping required base fields. |
| Defaults and cascade | Jekyll, Front Matter: Don't repeat yourself. Hugo, Front matter: Cascade. Obsidian Help, Properties: Templates distinguishes merging from inheritance. Keeping required base fields explicit when a consumer does not resolve live defaults is this skill's rule. |
| YAML envelope, quotes and dates | Jekyll, Front Matter: opening guidance and UTF-8 Character Encoding Warning. Obsidian Help, Properties: Text, List, Date and Date & time. Hugo, Front matter: Overview and Dates. Quoting a colon followed by a space and ambiguous text literals (such as `"00123"` or `"false"`), rejecting tabs and using ISO dates are this skill's portability rules. |
| One title | This skill's rule; the lenses do not prohibit a repeated H1. Omit an H1 that repeats the title, and require a `title` property only when the consumer needs it. |
| Commands own generated values | This skill's rule; the lenses do not separate generated and human-authored writes. Commands write plain values without overwriting human-authored sections. Views only filter. Machine state stays outside note front matter. |
| Validate before merge and Audit | This skill's rule, checking the field contract plus Jekyll, Front Matter: opening guidance and Don't repeat yourself; Hugo, Front matter: Fields, Parameters, Cascade and Dates; Obsidian Help, Properties: Property types, Property format and Templates. Audit checks these rules without adding new ones. |

## Applying the layers

Each consumer defines its own base, family and type or archetype fields. For example, a notes vault might choose `summary`, `created` and `tags` as base fields, add `status` and `updated` for a project family, and add type-specific extras only where needed.

Declare one combined schema for each family and selected type or archetype. A field shared by several archetypes still appears once. Resolve it to one name-bound type and one position. Record consumer mappings separately from the editable note shape.

Validate source records and effective consumer values. Inheritance applies only where the consumer resolves it. A missing required base field is a failure when the consumer does not supply it through resolved defaults. An optional blank is not a valid way to request a default. A combined display value is text, so validate its declared text format rather than parsing it as a date.

## Pitfalls

- BOM, leading blank lines or content before `---`, malformed YAML and tabs (Jekyll, Front Matter: opening guidance and UTF-8 Character Encoding Warning; this skill's rule for tabs).
- Duplicate keys or a property name with different types across records (Obsidian Help, Properties: Property format and Property types).
- Unquoted `: `, ambiguous text literals or internal links (Obsidian Help, Properties: Text and List; Hugo, Front matter: Overview; this skill's rule for quoting `: `).
- Comma-separated lists or a Tags type assigned to another key (Obsidian Help, Properties: List and Tags; this skill's rule against comma-separated strings).
- Nested fields in the Obsidian property editor, Markdown expected to render in text, or JSON expected to remain JSON (Obsidian Help, Properties: Not supported, Text and JSON properties).
- Template merging mistaken for live inheritance, or defaults assumed where a consumer does not resolve them (Obsidian Help, Properties: Templates; this skill's rule).
- Domain keys that reuse Hugo `type`, note synonyms exported as redirect `aliases`, or custom values outside `params` (Hugo, Front matter: Fields and Parameters).
- Taxonomy terms that publish to the same URL after normalization (Hugo, Front matter: Taxonomies). Feed collisions back to `taxonomy-design`.
- Deprecated `tag`, `alias` or `cssclass` keys (Obsidian Help, Properties: Deprecated properties).
- Unparsable dates, local display formats stored as values or an assumed timezone (Hugo, Front matter: Dates; Obsidian Help, Properties: Date and Date & time; this skill's rule for ISO dates).
- A composite text value treated as a date, copied contact details, blank optional fields or unstable order (this skill's rules).
- An H1 repeating the title, machine state added to notes, generated fields edited by hand or commands overwriting human-authored sections (this skill's rules).
- Jekyll unpublished content previewed without `--unpublished`, or native publication flags mistaken for domain state (Jekyll, Front Matter: Predefined Global Variables and Render Posts Marked As Unpublished; Hugo, Front matter: Fields).
