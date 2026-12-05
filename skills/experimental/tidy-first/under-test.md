# Get it under test first

Use when no test would fail on a planted bug in the code you will move. Test design, doubles and fixtures follow `test-design`; injection follows `bun-design` and `typescript-design`. Back to [SKILL.md](SKILL.md).

## Order

1. **Try a test-side seam.** Pass a fake through a parameter or factory the code already takes. Prefer injection to module mocking.
2. **Otherwise, a seam commit.** A `refactor:` commit made only of signature-preserving moves: a trailing parameter whose default reproduces the old hidden read, an extracted function, an extracted type. Its body names the test it enables. Keep package exports as they are; a test never widens them.
3. **Characterisation test commit.** A `test(...)` commit. Call the code, assert a value you know is wrong, copy the real value from the failure, repeat for each input you are curious about. The test records what the code does, not what it should do.
4. **Then the tidies, then the behaviour.**

## Rules

- Pin where the effects meet. From the change, list return values callers use, arguments it mutates and module state it writes; test at the nearest public point that sees them all. Several changes in one area: test once at their common caller.
- A pinned value that looks wrong stays pinned, with `suspicious:` in the test title and a line in the PR's "Parked" section. The fix is a later `fix:` commit that changes that assertion on purpose.
- Tests go through public or module-exported functions. A test that needs `as any`, bracket access or `@ts-expect-error` to reach code is a sign the seam is missing.
- Scratch refactoring to understand tangled code is fine on a throwaway branch. Delete it and restart from green in small steps.
- Judge a sprout commit by its call-site hunks: a new function with no caller changes no behaviour.
