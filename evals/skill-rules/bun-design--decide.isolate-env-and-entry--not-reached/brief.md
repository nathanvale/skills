# Eval case draft: bun-design:decide.isolate-env-and-entry:not-reached

- Skill: bun-design
- Rule: decide.isolate-env-and-entry
- Gap kind: not-reached

## Task for the agent under test

Fix `greet.ts` so importing `formatGreeting` from another module produces no side effects or stdout output, while running `bun greet.ts <name>` directly prints the greeting.
