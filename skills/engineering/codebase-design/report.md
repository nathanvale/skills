<!-- BEGIN:skills-blocks-report -->

# Report

Run `bun <skill-dir>/dist/cli.mjs report add` with judgment only, where `<skill-dir>` is the folder holding `SKILL.md`. A rule id is the code span opening each Decide line, review checklist line and situations row.

## After building

Pass `--mode` (steer, review or teach), `--task-kind` (from `report add --help`), repeated `--rule` and `--file` for rules applied and skill files opened, `--outcome clean` or `--outcome gap` with `--gap` (`missing-rule`, `wrong-rule`, `unclear` or `not-reached`) and `--gap-rule` (nearest rule for `missing-rule`), `--pushback` (`disagreed` or `none`), and an optional one-sentence `--note` (no code, secrets or paths).

## After a review report

Write one `--kind review` record with repeated `--clean-rule` for each rule checked clean. Then write one `--kind finding --source review` record per P0 or P1 with `--priority`, `--rule`, `--gap`, `--why`, `--file` and `--line`. Leave P2 and P3 out.

## After fixing a P0 or P1

Record a fix finding only after the fix is committed, as the last commit; otherwise record it later. Write one `--kind finding --source fix` record with `--priority`, `--rule`, `--gap`, `--why`, `--finding` (report or thread URL), `--expected` and `--actual`. Pass `--introduced-by` only when an add-only fix cannot be blamed. When no design skill owns the cause, pass `--skill none --rule none`.

Done when it confirms, skips or refuses. On a refusal, fix the named field once if the repair line says how; otherwise state it in one line and finish. On a failed or handoff result, report it in one line and do not retry. Records are written only by this command.

<!-- END:skills-blocks-report -->
