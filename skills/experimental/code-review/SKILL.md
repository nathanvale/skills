---
name: code-review
description: "Review the changes since a fixed point on two axes, Spec and Standards, where Standards also runs the review checklist of every design skill the diff touches (typescript-design, test-design, node-design, bun-design, swift-design, codebase-design). Use to review a branch, a pull request or work in progress against its ticket, spec and coding standards."
---

# Code Review

Two axes on the diff between `HEAD` and a fixed point:

- **Spec**: does the code do what its ticket and parent spec ask?
- **Standards**: does it follow the repository's coding standards, the smell baseline, and every routed design skill's review checklist?

Every reviewer runs as a fresh sub-agent, in parallel. This skill only routes, briefs and aggregates.

## 1. Pin the fixed point

No fixed point given: ask for one. Resolve it (`git rev-parse <fixed-point>`), capture `git diff <fixed-point>...HEAD` and `git log <fixed-point>..HEAD --oneline`, and stop if the ref is bad or the diff empty. List the changed files with `git diff --name-only <fixed-point>...HEAD`. For work in progress, compute the merge base (`git merge-base <fixed-point> HEAD`); the review input is `git diff <merge-base>` (uncommitted edits included) followed by `git diff --no-index /dev/null <file>` for each untracked file from `git ls-files --others --exclude-standard`, and the changed files are `git diff --name-only <merge-base>` plus those untracked files. Write that combined input once to a file in the system temp folder, run the empty check on it, and give every reviewer that file in place of the diff command, so all of them read the same snapshot. Record the size: `git diff --shortstat` on the same range, plus any untracked files.

## 2. Find the spec and the standards

- Spec: the ticket and its parent spec, from issue references in the commits, a path the user passed, `docs/`, `specs/` or `.scratch/`, or `.review/SPEC.md` (where a coordinator places the spec for a reviewer). None found: ask; if there is none, the Spec reviewer hunts for bugs instead (step 4).
- Standards: every file that says how code is written. `CODING_STANDARDS.md` and `CONTRIBUTING.md` are always on the list when present, with the files they name.

## 3. Route the design skills

Match the changed files and hunks against this table. A row matches when any changed file or hunk fits it. Record each match and its evidence (file and line).

| Route when the diff... | Skill | Reviewer runs |
| --- | --- | --- |
| changes any `.ts`, `.tsx`, `.mts` or `.cts` file | `typescript-design` | its Review mode |
| changes a test, fixture, test double, snapshot or harness (`*.test.*`, `*.spec.*`, `tests/`, `__tests__/`, `fixtures/`) | `test-design` | its Review mode |
| changes behaviour in non-test source (a new or changed branch, return value, error or side effect) and changes no test that covers it | `test-design` | its Review mode, plus: name each behaviour change that has no test |
| imports `node:*` or uses streams, child processes, signals, `AbortController`, timers or process exit in non-test source | `node-design` | its Review mode |
| uses `Bun.*`, any `bun:*` import (`bun:test` included), `$` from Bun Shell, `bunfig.toml`, `bun build` or a Bun version pin, in source or tests | `bun-design` | its Review mode |
| changes a `.swift` file, `Package.swift`, an Xcode project (`.xcodeproj`, `.pbxproj`, `.xcconfig`), an entitlements file or an `Info.plist` | `swift-design` | its Review mode |
| adds or changes a module's exported interface, a seam or an adapter | `codebase-design` | its seven tests (depth is a property of the interface, deletion test, interface as test surface, one adapter is a hypothetical seam, accept dependencies, return results, small surface area) |

Rows apply to test files like any other file: a `.ts` test routes `typescript-design` and `test-design`, and a test importing `bun:test` also routes `bun-design`, whose checklist owns the `bun:test` lines. The one exception: `node:*` imports in test files alone do not route `node-design`.

Resolve each routed skill to its installed `SKILL.md` and give the reviewer that absolute path; never paste the skill into the brief. A routed skill that is not installed is reported as a gap, not skipped silently.

## Every brief

Paste this section into every brief in step 4.

Every reviewer uses one scale. P0: wrong or unsafe as it stands. P1: a real defect, or a broken documented standard or checklist line, that will cause harm soon; a break of the ticket's acceptance is at least P1. P2: minor. P3: a nit. Unsure between two: the lower. Only P0 and P1 hold a merge; P2 and P3 are optional.

Last line of every reply: `NOT REVIEWED: <each changed file or hunk you did not read, or none>`.

## 4. Spawn the reviewers in parallel

Send every call in one message:

- **Spec reviewer**: diff command, commit list, spec text or path. Brief: "Report (a) requirements missing or partial, (b) behaviour nobody asked for, (c) requirements that look implemented but wrong. Quote the spec line for each. Under 400 words." With no spec, the brief is instead: "There is no spec. Hunt for bugs: wrong conditions, off-by-one errors, unhandled errors, empty or missing input, and edge cases the code does not handle. Give each a priority, file, line and the input that breaks it. Under 400 words."
- **Repository standards reviewer**: diff command, commit list, the standards files from step 2, and the smell baseline from Matt Pocock's `code-review` skill (`mattpocock-skills:code-review`, not this one) (read it from its installed `SKILL.md` and paste the list; if it is not installed, the reviewer runs without it and the report names the missing baseline as a gap). Brief: "Report every breach of a documented standard, citing file and rule, and every baseline smell as a judgement call. A documented standard overrides the baseline. Skip what tooling enforces. Say whether the change mixes structure (a rename, move or refactor) with behaviour, or holds more than one independent change; either way, name the split. Under 400 words."
- **One design reviewer per routed skill**: diff command, commit list, the skill's `SKILL.md` path and the matching evidence from step 3. Brief: "Read `<path>` in full, then follow its Review mode on this diff: change nothing, open its `review-checklist.md` and name every line as a finding or as clean. Give each finding a priority, file, line, the checklist line it breaks and why. Name each line by its id; where the checklist has no ids, quote enough of the line's opening words to tell it from every other line. Name clean lines the same way; a group is fine when every line is named. Do not run the skill's `report add` step or write any file: the reviewer stays read-only, so list anything that step would record (a missing rule, an unclear line) under `Skill gaps` at the end of your reply. First line of your reply: `READ: <every file you opened from the skill folder>`." When the matching row in step 3 adds a route-specific instruction (such as naming each behaviour change that has no test), include that instruction in the brief. For `codebase-design`, which has no Review mode or checklist, the brief is instead: "Read `<path>` in full. Change nothing. Judge this diff against each of these seven tests: <paste the seven from step 3>. Name every test as a finding or as clean, with priority, file, line and why for each finding. First line of your reply: `READ: <every file you opened>`."

## 5. Check each design reply

A design reply counts only when its `READ:` line names the skill's `SKILL.md` and its `review-checklist.md` (for `codebase-design`, its `SKILL.md`), and it names every checklist line (by id, or by opening words where the checklist has none; for `test-design`, its Decide and Check lists both) or every test. Otherwise start one fresh reviewer with the same brief; a second miss is reported as a gap. Never fill a gap yourself. Carry each reply's `Skill gaps` into the report under its skill.

## 6. Report

```text
## Spec
<Spec reviewer's report>

## Standards
### Repository standards
<report>
### <skill> (routed by <evidence>)
<report>
...

## Routing
| Skill | Routed | Evidence | Checklist lines | Findings |

## Size
<files and lines changed; the split, if the Standards reviewer named one>

## Not reviewed
<changed files no reviewer read, then each reply's NOT REVIEWED line>
```

End with one line per axis: its finding count and its worst finding. Do not merge or rerank across axes or across skills: a change can pass one and fail another, and separate reports stop one from hiding the other. After the reports, add `## Same issue, several reviewers`: one line per issue that two or more reviewers raised, naming each report, so the reader counts it once.

Last line of the report: `Hold: yes` with each P0 and P1 finding named, or `Hold: no`. This reads the findings as they stand; it reranks nothing. A file under `## Not reviewed` is unreviewed, not clean: list it after `Hold:` as a gap.
