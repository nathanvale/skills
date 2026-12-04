<!-- BEGIN:skills-blocks-report -->

# Report

Run `bun <skill-dir>/dist/cli.mjs report add` with this use's facts, where `<skill-dir>` is the folder holding `SKILL.md`:

- `--mode`: steer, review or teach, the mode you are ending.
- `--task-kind`: one of the kinds `report add --help` lists.
- `--rule` for each rule you applied and `--file` for each skill file you opened, repeated; a rule id is the code span that opens each Decide line, review checklist line and situations row.
- `--outcome clean`, or `--outcome gap` with `--gap` and `--gap-rule`: `missing-rule` (no rule covered the case; give the nearest rule), `wrong-rule` (a rule led you wrong), `unclear` (you could not apply a rule as written) or `not-reached` (a rule applied but you reached it too late or not at all).
- `--pushback disagreed` when the person or a reviewer disagreed with this skill's advice; otherwise `--pushback none`.
- `--note`: at most one plain sentence; no code, secrets or paths.

Done when it confirms or refuses. On a refusal, fix the named field once if the repair line says how; otherwise state the refusal in one line and finish. Records are written only by this command.

<!-- END:skills-blocks-report -->
