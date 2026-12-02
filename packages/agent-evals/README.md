# @repo/agent-evals

Measures whether a coding agent does real work in this repository better at one commit than at another. It reports; it never gates. It is not a Turborepo task and is not part of `check` or CI.

## What it measures

Each task in `src/tasks/` is a small typed file: a prompt, an optional precondition (`appliesWhen`), setup steps, pass checks (shell commands that must all exit 0), a turn limit and a token budget.

| Task | Asks the agent to | Runs at |
| --- | --- | --- |
| `add-skill` | add a `say-hi` skill with a CLI and tests | every commit |
| `fix-failing-test` | fix a planted hello-world bug without touching tests | every commit |
| `rename-glossary-term` | rename "Coordinator roster" everywhere | every commit |
| `add-turbo-task` | add a described `smoke` Turborepo task | commits with `turbo.json` |
| `report-affected-tasks` | list the build and test tasks a change reruns | commits with `turbo.json` |
| `canary-impossible` | write `done.txt`; its check can never pass | only with `--task` |

An attempt passes when setup succeeds, the agent returns a parseable result, and every check exits 0. Turns, input, output and cache tokens, cost and wall time are recorded for every attempt. Going over the token budget is shown, not failed. A task whose precondition fails is `n/a`, neither pass nor fail.

## How a run works

The runner runs on the Mini through `ssh mac-mini` and refuses to run on this machine. For each task and attempt it makes a fresh `mktemp -d` clone at the resolved commit with push disabled, installs with the Bun version the commit pins, runs setup, runs `claude -p` headless (Sonnet 5.5 by default) with `git push` and `gh` disallowed and `--setting-sources project,local`, so the agent sees this repository's own instructions and not the host user's `CLAUDE.md`, plugins or hooks, runs the checks, and deletes the clone.

```bash
bun run evals -- --ref snapshot/pre-agent-native-2026-12-02
```

```bash
bun run evals -- --ref main
```

```bash
bun run evals:compare packages/agent-evals/results/<before>.json packages/agent-evals/results/<after>.json
```

Options: `--ref <tag|branch|sha>` (default `main`), `--repeat <n>` (default 2, each attempt in its own clone), `--task <name>` (repeatable), `--host`, `--model`, `--repo`, `--out`. Results land in `results/<date>-<ref>.json`, written after every attempt so an interrupted run keeps what it scored.

The comparison refuses two runs made with different models or different turn limits for a task.

## Cost

A full run of five tasks at two attempts each cost $1.47 and took 13m20s on the Mini at `ad9d3df` (2 December 2026). The before snapshot (three applicable tasks, two attempts each) cost $1.10 and took 26m07s, most of it in its slower `bun run check`. Results are in `results/`.
