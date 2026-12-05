# Tidy-first review checklist

For `code-review` and reviewer cards. The reviewer is never the author agent. Checks red: report "not ready" and stop. A quiet bot review is no evidence of a clean split. Change nothing. Back to [SKILL.md](SKILL.md).

Read the diff with `git diff --color-moved -M` first, so moves read as moves.

1. Is the PR one logical change, with only the files that change needs?
2. Does each commit's label match its diff? A `refactor:` or `style:` commit with a behaviour change, or a `test(...)` commit touching non-test paths, is **P1**.
3. Is each commit one kind, with structure before behaviour?
4. Does every structure commit leave assertions, expected values, fixtures, snapshots and public types untouched?
5. Does any structure commit merge or invert a condition, reuse an existing helper, move code across `await`, or move untested code? If so, is the matching check from [safety-checks.md](safety-checks.md) shown, line by line?
6. Does the tidy touch only code the change needs? Does a half-tidy hide a smell the next change will meet?
7. Do review-fix commits keep each fix apart from any tidy, one commit per finding?
8. Is any "refactor" really a decision (public API, persisted format, cross-package)? That needs the human owner.
9. Are parked tidies listed in the PR's "Parked" section rather than added to the diff?
10. Was code squeezed or an assertion deleted to fit a size gate?

Severity: **P1** when structure hides behaviour (line 2, and any line where a hidden behaviour change is traced). Otherwise a parked **P2**. A design decision found under line 8 stops the review and goes to the human owner.

Verdict: **PASS**, or **FIX** with each P1 and the smallest repair (split, reorder or relabel on a fresh branch before the first push; added commits or a fresh PR after).

Done when every line above is named as a finding or as clean.
