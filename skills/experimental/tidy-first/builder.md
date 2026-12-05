# Tidy first: builder card paragraph

Paste this paragraph into builder card step 0 instead of loading the whole skill. Reviewer and fixer cards load [SKILL.md](SKILL.md).

> One commit changes structure (names, moves, extraction) or behaviour (anything a caller, user or test can observe), never both; structure lands first. The label is a promise: `refactor:` and `style:` change no behaviour, and `test(...)` touches only test paths. Before the first edit, state in one line what you will tidy for this change; tidy nothing else, and list the rest in the PR's "Parked" section. A tidy commit leaves assertions, public types and exports unchanged and adds no cast or suppression. Commits came out mixed before the first push: redo them on a fresh branch; never rebase.
