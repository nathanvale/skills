# scripts-are-glue

`repository/scripts-are-glue` refuses anything in `scripts/` that is more than glue.

Anything a person or agent runs by name is a `skills` CLI command in `packages/skills-cli` (design row R14). The command gives JSON output, help, and refusals that end with a `Repair:` line (row A4). A file in `scripts/` may only call such a command, so it has no other way to fail.

## What it refuses

- `process.exit(...)` or `process.exitCode`: an exit code set outside the kernel carries no repair.
- `throw`: a thrown error carries no repair.
- Logic: `if`, `?:`, `switch`, `try`, loops, functions and classes.
- A file longer than 20 lines.

## Repair

Move the logic into a command under `packages/skills-cli/src/<subject>/`, register it in `packages/skills-cli/src/commands.ts`, and declare each refusal as a station with its repair. Then call the command from `package.json`, a hook, or a one-line wrapper here:

```ts
import "../packages/skills-cli/src/cli.ts";
```

Proof: `packages/repository-checks/tests/scripts-are-glue.test.ts` lints a planted `process.exit(1)` and expects this rule.
