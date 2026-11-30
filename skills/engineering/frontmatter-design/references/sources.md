# Sources

Checked on 30 Nov 2026. The owner decisions in `in/our-decisions.md` override the lenses. The brief sets composition and validation scope. `in/article.md` supplies ideas; its links are leads, not evidence.

## Jekyll, Front Matter

[Front Matter](https://jekyllrb.com/docs/front-matter/).

- **Opening guidance.** Valid YAML sits between `---` delimiters at the very start. A file with this block is processed by Jekyll.
- **UTF-8 Character Encoding Warning.** A BOM can break processing.
- **Predefined Global Variables.** `layout`, `permalink` and `published` have engine meanings. `published: false` suppresses publication.
- **Render Posts Marked As Unpublished.** `--unpublished` includes suppressed content in a preview.
- **Custom Variables.** Custom fields are available as `page.<key>`.
- **Predefined Variables for Posts.** `date` affects sorting. Jekyll accepts optional time and offset components. `categories` and `tags` accept lists or space-separated strings.
- **Don't repeat yourself.** Configuration defaults supply shared predefined or custom values. Files override only differences.

Apply the YAML envelope and defaults. The owner requires all four base fields in core wiki records. Jekyll's empty-block support does not relax that requirement. Use lists even though Jekyll also accepts space-separated tags.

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

Use a flat note schema and one type per name. The owner adds fixed key order, omits empty optional fields and excludes machine-only booleans. These are owner rules, not Obsidian requirements. Keep the owner's `next_time` display value as text; its date prefix does not make the whole value a date.

## Rule trace

Owner item numbers refer to the bullets in `in/our-decisions.md`.

| Skill rule | Authority and application |
| --- | --- |
| Markdown database pattern | Owner item 1. File = record, properties = columns, folder = table, saved view = query. The article supports the model. Use the brief's exact preferred spelling. |
| Composition and schema ownership | Brief. Consume `domain-modeling` and `taxonomy-design` outputs. Define keys, types, layers, order, values and validation here. |
| Define the schema | Brief and article schema-validation idea. The field contract makes requiredness, values, defaults, order and writers checkable. |
| Three layers and base order | Owner item 2 supplies `family`, `summary`, `created`, `tags`, then family fields and archetype extras. Item 8 requires fixed order. The skill adopts the listed base order. Obsidian Help, Properties: Property types and Tags guide base types. |
| Types bound to names and real lists | Obsidian Help, Properties: Property types, List and Tags. Hugo, Front matter: Overview confirms native values. The article rejects comma-separated strings. |
| Stable keys, view labels and reserved meanings | Owner item 3. Hugo, Front matter: Fields and Parameters require reserved names and `params`. Obsidian Help, Properties: Default properties and Deprecated properties identify native names. |
| One field per concept | Owner item 4 requires the combined `next_time` text value. Obsidian Help, Properties: Property format requires unique keys. Obsidian's atomic-value guidance does not override the owner's combined display concept. |
| Pointers and small values | Owner item 6 requires `contact_sources` entries in `<prefix>:<identifier>` form. Obsidian Help, Properties: Not supported keeps long Markdown in the body. |
| Omit optional blanks and fix order | Owner items 7 and 8. Obsidian Help, Properties: Property format permits any order; the owner requires a stable one. Required base fields are not optional. |
| Defaults and cascade | Jekyll, Front Matter: Don't repeat yourself. Hugo, Front matter: Cascade. Obsidian Help, Properties: Templates distinguishes merging. Owner item 2 keeps base fields explicit for the core wiki tool. |
| YAML envelope, quotes and dates | Jekyll, Front Matter: opening guidance and UTF-8 Character Encoding Warning. Obsidian Help, Properties: Text, List, Date and Date & time. Hugo, Front matter: Overview and Dates. Owner item 8 requires quotes for `: ` and ISO dates. The article flags tabs. Quote text such as `"00123"` or `"false"` when the schema requires text. |
| One title | Owner item 8 and the article prohibit a repeated H1. Owner item 2 supplies the base fields; the article's `title` is not a fifth base field. |
| Commands own generated values | Owner items 5 and 9. Commands write plain values. Views only filter. Machine state stays outside note front matter. People edit only their own free section. |
| Validate before merge and Audit | Brief and article schema-validation idea. Check the field contract plus Jekyll, Front Matter: opening guidance and Don't repeat yourself; Hugo, Front matter: Fields, Parameters, Cascade and Dates; Obsidian Help, Properties: Property types, Property format and Templates. Audit checks these rules without adding new ones. |

## Applying the layers

The base is always `family`, `summary`, `created`, `tags`. A person family can add `status`, `updated`, `record_id`, `aliases`, `contact_sources`, `relationship`, `archetypes` and dashboard fields from its consumer table. These are examples from owner item 2, not universal requirements. Archetypes add only their extras.

Declare one combined schema for each family and selected type or archetype. A field shared by several archetypes still appears once. Resolve it to one name-bound type and one position. Record consumer mappings separately from the editable note shape.

Validate source records and effective consumer values. Inheritance applies only where the consumer resolves it. A missing base field in a core wiki record is still a failure. An optional blank is not a valid way to request a default. A combined display value is text, so validate its declared text format rather than parsing it as a date.

## Pitfalls

- BOM, leading blank lines or content before `---`, malformed YAML and tabs (Jekyll, Front Matter: opening guidance and UTF-8 Character Encoding Warning; article).
- Duplicate keys or a property name with different types across records (Obsidian Help, Properties: Property format and Property types).
- Unquoted `: `, ambiguous text literals or internal links (owner item 8; Obsidian Help, Properties: Text and List; Hugo, Front matter: Overview).
- Comma-separated lists or a Tags type assigned to another key (article; Obsidian Help, Properties: List and Tags).
- Nested fields in the Obsidian property editor, Markdown expected to render in text, or JSON expected to remain JSON (Obsidian Help, Properties: Not supported, Text and JSON properties).
- Template merging mistaken for live inheritance, or defaults used to remove required core wiki fields (Obsidian Help, Properties: Templates; owner item 2).
- Domain keys that reuse Hugo `type`, note synonyms exported as redirect `aliases`, or custom values outside `params` (Hugo, Front matter: Fields and Parameters).
- Taxonomy terms that publish to the same URL after normalization (Hugo, Front matter: Taxonomies). Feed collisions back to `taxonomy-design`.
- Deprecated `tag`, `alias` or `cssclass` keys (Obsidian Help, Properties: Deprecated properties).
- Unparsable dates, local display formats stored as values or an assumed timezone (Hugo, Front matter: Dates; Obsidian Help, Properties: Date and Date & time; owner item 8).
- A composite text value treated as a date, copied contact details, blank optional fields or unstable order (owner items 4, 6, 7 and 8).
- An H1 repeating the title, machine state added to notes, generated fields edited by hand or commands overwriting a person's free section (owner items 5, 8 and 9).
- Jekyll unpublished content previewed without `--unpublished`, or native publication flags mistaken for domain state (Jekyll, Front Matter: Predefined Global Variables and Render Posts Marked As Unpublished; Hugo, Front matter: Fields).
