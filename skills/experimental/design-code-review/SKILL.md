---
name: design-code-review
description: "Review the changes since a fixed point on two axes, Spec and Standards, where Standards also runs the review checklist of every design skill the diff touches (typescript-design, test-design, node-design, bun-design, codebase-design). Use to review a branch, a pull request or work in progress against its ticket, spec and coding standards."
---

# Design Code Review

Two axes on the diff between `HEAD` and a fixed point:

- **Spec**: does the code do what its ticket and parent spec ask?
- **Standards**: does it follow the repository's coding standards, the smell baseline, and every routed design skill's review checklist?

Every reviewer runs as a fresh sub-agent, in parallel. This skill only routes, briefs and aggregates.

## 1. Pin the fixed point

Resolve it (`git rev-parse <fixed-point>`), capture `git diff <fixed-point>...HEAD` and `git log <fixed-point>..HEAD --oneline`, and stop if the ref is bad or the diff empty. List the changed files with `git diff --name-only <fixed-point>...HEAD`.

## 2. Find the spec and the standards

- Spec: the ticket and its parent spec, from issue references in the commits, a path the user passed, or `.review/SPEC.md`. None found: ask; if there is none, the Spec reviewer reports "no spec available".
- Standards: every file that says how code is written. `CODING_STANDARDS.md` and `CONTRIBUTING.md` are always on the list when present, with the files they name.

## 3. Route the design skills

Match the changed files and hunks against this table. A row matches when any changed file or hunk fits it. Record each match and its evidence (file and line).

| Route when the diff... | Skill | Reviewer runs |
| --- | --- | --- |
| changes any `.ts`, `.tsx`, `.mts` or `.cts` file | `typescript-design` | its Review mode |
| changes a test, fixture, test double, snapshot or harness (`*.test.*`, `tests/`, `__tests__/`, `fixtures/`, `bun:test` imports) | `test-design` | its Review mode |
| imports `node:*` or uses streams, child processes, signals, `AbortController`, timers or process exit in non-test source | `node-design` | its Review mode |
| uses `Bun.*`, `bun:*` (other than `bun:test`), `$` from Bun Shell, `bunfig.toml`, `bun build` or a Bun version pin in non-test source | `bun-design` | its Review mode |
| adds or changes a module's exported interface, a seam or an adapter | `codebase-design` | its six tests (deep module, deletion test, interface as test surface, one adapter is a hypothetical seam, accept dependencies, return results) |

Test files alone route only `test-design`: their `node:*` and `bun:test` imports are test-design's business.

Resolve each routed skill to its installed `SKILL.md` and give the reviewer that absolute path; never paste the skill into the brief. A routed skill that is not installed is reported as a gap, not skipped silently.

## 4. Spawn the reviewers in parallel

Send every call in one message:

- **Spec reviewer**: diff command, commit list, spec text or path. Brief: "Report (a) requirements missing or partial, (b) behaviour nobody asked for, (c) requirements that look implemented but wrong. Quote the spec line for each. Under 400 words."
- **Repository standards reviewer**: diff command, commit list, the standards files from step 2, and the smell baseline from Matt Pocock's `code-review` skill (read it from its installed `SKILL.md` and paste the list). Brief: "Report every breach of a documented standard, citing file and rule, and every baseline smell as a judgement call. A documented standard overrides the baseline. Skip what tooling enforces. Under 400 words."
- **One design reviewer per routed skill**: diff command, commit list, the skill's `SKILL.md` path and the matching evidence from step 3. Brief: "Read `<path>` in full, then follow its Review mode on this diff: change nothing, open its `review-checklist.md` and name every line as a finding or as clean. Give each finding a priority, file, line, the checklist line it breaks (by its id) and why. Name clean lines by id; a group is fine when every id is listed. Do not run the skill's `report add` step or write any file. First line of your reply: `READ: <every file you opened from the skill folder>`." For `codebase-design`, which has no checklist, the brief names its six tests from step 3 in place of the checklist.

## 5. Check each design reply

A design reply counts only when its `READ:` line names the skill's `SKILL.md` and its `review-checklist.md` (for `codebase-design`, its `SKILL.md`), and it names every checklist id or test. Otherwise start one fresh reviewer with the same brief; a second miss is reported as a gap. Never fill a gap yourself.

## Priorities

Every reviewer uses one scale. P0: wrong or unsafe as it stands. P1: a real defect, or a broken documented standard or checklist line, that will cause harm soon; a break of the ticket's acceptance is at least P1. P2: minor. P3: a nit. Unsure between two: the lower. Only P0 and P1 hold a merge.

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
```

End with one line per axis: its finding count and its worst finding. Do not merge or rerank across axes or across skills: a change can pass one and fail another, and separate reports stop one from hiding the other. After the reports, add `## Same issue, several reviewers`: one line per issue that two or more reviewers raised, naming each report, so the reader counts it once.
