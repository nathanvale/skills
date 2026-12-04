<!-- BEGIN:skills-blocks-owned-copies -->

# Owned copies

Read this before your first citation of a book, chapter, item or section, in any mode. Books in [sources.md](sources.md) are cited by chapter, item or section, never copied.

Read the person's book library once per session, before that first citation: `cat "${NATHANVALE_SKILLS_DATA_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/nathanvale-skills}/book-library.json"` (`{"offer": "ask" | "never", "books": [{"title": "...", "path": "..."}]}`). No file means nothing owned and `offer` is `ask`. A book is owned only when the library gives its path; use only those paths.

- **Cite from memory by chapter, item or section.** Read an owned copy only when you are unsure, when the claim rests on a specific detail or an uncommon edge case, when the person pushes back, or in teach mode. Then cite a PDF by its PDF page index, or an EPUB by its chapter and section; where the copy disagrees with this skill, the copy wins and you say so.
- **Read an owned copy on standard output.** Always pass the registered path as a single-quoted (shell-escaped) argument after `--`, never interpolated inside double quotes or script source, so characters such as `$` or apostrophes stay literal. PDF: find the page index with `pdftotext -layout -- '<path>' - | awk 'BEGIN{RS="\f"} /<term>/{print NR}'` and read one page with `pdftotext -f <n> -l <n> -layout -- '<path>' -`, so no file is written. EPUB: list entries with `unzip -l -- '<path>'` and read the table of contents or a chapter on standard output with `unzip -p -- '<path>' '<entry>'`, then cite by chapter and section.
- **Teach, owned:** opening the page or book is macOS only; on other platforms, name the PDF page index or EPUB chapter and section for the person instead. On macOS, show the copy where the cited section starts and say you showed it. PDF (pass path and page as arguments via `on run argv`, never interpolated into AppleScript source): `osascript -e 'use framework "Foundation"' -e 'on run argv' -e 'set fileUrl to (absoluteString() of (fileURLWithPath_(item 1 of argv) of NSURL of current application) as text) & "#page=" & (item 2 of argv)' -e 'tell application "Google Chrome" to open location fileUrl' -e 'end run' -- '<path>' '<n>'`. EPUB: `open -a Books -- '<path>'`, then name the chapter and section heading.
- **Not owned, `offer` is `ask`:** make this the last line of your first reply that cites a book, after any question: "Own this book as a PDF or EPUB? Give me its path and I'll use it from now on (or say never)." Save the answer to the book library, creating it (folder 0700, file 0600) if missing; "never" sets `offer` to `never`.
- **Book text stays with the book.** Keep it out of repositories, commits, pull requests and lessons; quote at most one sentence to the person.

<!-- END:skills-blocks-owned-copies -->

## Swift and macOS platform precedence

The copy-wins rule above applies to what a book says. On current macOS and Swift platform behaviour, a current Apple or Swift source in [sources.md](sources.md) wins over an older book such as Levin (2012) (pre-TCC background only).
