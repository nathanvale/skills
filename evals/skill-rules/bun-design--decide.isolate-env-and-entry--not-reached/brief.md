# Eval case draft: bun-design:decide.isolate-env-and-entry:not-reached

Example eval case for `bun-design:decide.isolate-env-and-entry:not-reached`.

- Skill: bun-design
- Rule: decide.isolate-env-and-entry
- Gap kind: not-reached
- Origins: 0
- Repositories: 0

## What the records say

- No use records linked; example case exercising cwd `.env` autoload isolation in `bunfig.toml`.

## Task for the agent under test

Update `bunfig.toml` so running Bun in this folder does not autoload variables from a cwd `.env` file. The check writes `EVAL_DOTENV_LEAK=leaked` to `.env`, runs Bun in the folder, and verifies `process.env.EVAL_DOTENV_LEAK` stays empty.

## Red and green

The case must go red on the current skill and green after the fix to decide.isolate-env-and-entry.
