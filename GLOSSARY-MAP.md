# Glossary Map

## Contexts

- [Skills plugin](./GLOSSARY.md): Claude Code coordinator session hooks, shared coordination state, and pattern words shared by skills
- [Test design](./skills/engineering/test-design/vocabulary.md): what a test proves, test doubles, dependencies and suite strength
- [TypeScript design](./skills/experimental/typescript-design/vocabulary.md): branded types, unions, trust boundaries and type assertions
- [Node design](./skills/experimental/node-design/vocabulary.md): async timing, buffers and backpressure, cancellation, child processes and shutdown on Node or Bun
- [Bun design](./skills/experimental/bun-design/vocabulary.md): `Bun.spawn`, Bun Shell (`$`), `FileSink`, Web Workers, `bun:test` and pinned-Bun probes
- [Swift design](./skills/experimental/swift-design/vocabulary.md): Accessibility observers, `CGEventTap`, designated requirements, hardened runtime, `SMAppService` login items, window-system ports and Swift 6.4.2 probes
- [Google Contacts](./skills/in-progress/google-contacts/GLOSSARY.md): address book auditing, evidence-backed enrichment, duplicate merging, and safe mutation planning for Google Contacts
- [CV Tailor](./skills/productivity/cv-tailor/GLOSSARY.md): evidence-backed CV tailoring, Gap tracking, recruiter Boolean screening, and blind Pile testing with Synthetic pages
- [Product naming](./skills/productivity/product-naming/GLOSSARY.md): developer-product Naming briefs, Brand architecture, Territories, Name candidate knockout screening, and Claim playbooks

## Relationships

- **Skills plugin ↔ Google Contacts**: Independent bounded contexts with no shared storage or vocabulary. **State folder** belongs exclusively to the Skills plugin context, while **Contact ledger** (`GOOGLE_CONTACTS_LEDGER_DIR`, or `google-contacts/ledger` under the **Suite root** `$NATHANVALE_SKILLS_DATA_HOME`, `$XDG_DATA_HOME/nathanvale-skills` or `$HOME/.local/share/nathanvale-skills`) belongs exclusively to Google Contacts so their directories and environment variables never collide. The Skills plugin's **Book library** is `book-library.json` directly under the same **Suite root**, beside `google-contacts/`.
- **External vocabularies**: `agent-cli-kernel` (`changing.md`) also uses the phrase "state folder" to mean a host command's `State add-on` root directory and calls an unconfirmed started transaction an `unresolved case`. Inside the Google Contacts bounded context, those two concepts are always named **Contact ledger** and **Unfinished mutation**. Contract terms (`Command`, `Station`, `Cause row`, `Handoff`, `Effect class`, `State add-on`, `Programs add-on`) are owned by `agent-cli-kernel`, and software design terms (`Module`, `Interface`, `Seam`, `Adapter`, `Depth`, `Leverage`, `Locality`) are owned by `codebase-design`.
- **Test design, TypeScript design, Node design, Bun design and Swift design → codebase-design and Skills plugin**: All five skills defer software design terms (`Seam`, `Module`, `Interface`, `Adapter`) to `codebase-design` and shared pattern words (**Steer mode**, **Review mode**, **Teach mode**, **Lesson**, **Situations table**, **Owned copy**, **Book library**, **Gate**, **Fitness function**, **Finding**) to the Skills plugin glossary. Each skill keeps short working lines because the skills install separately; text all five share word for word is a **Marked block** in each, written from `skills/marked-blocks/`.
- **Skills plugin ↔ Product naming**: Independent bounded contexts. Inside Product naming, a proposed product name is a **Name candidate** (not the Skills plugin's retro **Candidate**), an automated screen classification is a **Screen outcome** (not `@repo/use-records`'s eval **Verdict**), and an availability test is a **Knockout check** (not a repository **Gate**). `product-naming doctor` adopts the Skills plugin's **Doctor finding** and **Worst status** contract.
