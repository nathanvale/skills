# Sources and evidence

Back to [SKILL.md](SKILL.md).

## Books

- Timing and size: Kent Beck, _Tidy First?_ (2023).
- Safe mechanics: Martin Fowler, _Refactoring_ (2nd ed, 2018); Michael Feathers, _Working Effectively with Legacy Code_ (2004); Christian Clausen, _Five Lines of Code_ (2021).
- Review practice: Adrienne Braganza, _Looks Good To Me_ (2024).

## Evidence, 28 November to 5 December 2026

Twelve repository coordinators replayed about 1,480 commits; about 100 mixed structure and behaviour. The worst were mislabelled, and review passed them:

- agent-cli-kernel `8181eded`: a `test:` commit removed a guard in `writeRootedFile`.
- agent-cli-kernel `9276634e`: a `refactor:` turned two red tests green.
- agent-cli-kernel `db642ca5`: a 24-file `refactor:` dropped a recheck; round 2 found a P0.
- streamdeck-playground `a7f3e01`: a `refactor:` changed refresh, logging and `await` order.
- hyperflow `a0d2702`: a `refactor:` dropped a menu.
- agent-wiki-core `c164efd`: a 991-line algorithm rewrite as `refactor:`; `72f6005` deleted an assertion to fit a line cap.
- agent-repo-template `6468ef6b`: a `test:` commit changed production rules.

Mixing comes mostly from review-fix rounds, test fakes tidied inside a fix, and extractions forced by size or Fallow gates. Reviewers have asked for splits (CodeRabbit on agent-repo-template #303; agent-wiki-core #29, #141, #150), but not reliably.
