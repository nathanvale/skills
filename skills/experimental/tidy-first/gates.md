# Gates

Prefer a gate to a reminder. Each gate names the config that enforces it and has a planted violation proving it fires. Back to [SKILL.md](SKILL.md).

## Existing, point to them

- Lint `no-explicit-any`, the suppression ratchet in `recorded-hits/`, the Fallow baseline and `public-surface.json`, where the repository has them.
- Dead code and unused exports: Fallow, `tsc --noUnusedLocals`.
- Public declaration output unchanged for tidy commits: `tsc --declaration` diff.

## Proposed

- A `test(...)` commit touches only test paths. Cheapest catch for the mislabelled commits in [sources.md](sources.md).
- A `refactor:` or `style:` commit leaves test assertions and snapshots unchanged, and tests pass at each commit.
- A tidy commit adds no cast, `any`, `!`, `@ts-expect-error`, suppression or recorded hit. Tokenise; exempt `as const`, `satisfies` and `import ... as`; judge moved lines with `--color-moved`.
- Tidy commits come before behaviour commits in a PR.
- A finding raised by review three times becomes a gate instead of another comment.

## Not gates

- No PR size flag on total lines or files: it fired on 40 to 70 percent of last week's PRs. If one is wanted, count non-test source only.
- No commitlint rule: most repositories have no commitlint.
- The mixed-commit rate is a signal to look at, never a target; a rate target invites relabelling instead of splitting.

## Judgment (answer in the PR body)

- Does the tidy make the change measurably easier?
- Was the stop boundary honoured?
- Is the structure change reversible, with no outside effect?
