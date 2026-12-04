import { runProcess } from "agent-cli-kernel";
import { hostFrom, reportCli } from "@repo/use-records";
import ledger from "../rule-ledger.json" with { type: "json" };

await runProcess(
  reportCli(
    {
      skill: "typescript-design",
      ledger,
      taskKinds: [
        "domain-types",
        "errors-and-results",
        "module-api",
        "refactor",
        "state-modelling",
        "trust-boundary",
        "other",
      ],
      files: [
        "SKILL.md",
        "gates.md",
        "lessons/0001-branded-types-for-units.html",
        "lessons/0002-branded-types-for-identifiers.html",
        "lessons/0003-parse-dont-validate.html",
        "lessons/0004-result-unions.html",
        "lessons/0005-discriminated-unions-and-exhaustiveness.html",
        "lessons/0006-named-options-over-boolean-flags.html",
        "lessons/0007-literal-unions-over-enums.html",
        "lessons/0008-deriving-types-from-types.html",
        "lessons/0009-type-guards-and-assertion-functions.html",
        "lessons/0010-injecting-volatile-dependencies.html",
        "lessons/0011-invariants-in-types-not-comments.html",
        "lessons/0012-compiler-and-lint-gates.html",
        "lessons/0013-annotation-satisfies-assertion.html",
        "lessons/README.md",
        "owned-copies.md",
        "report.md",
        "review-checklist.md",
        "situations.md",
        "sources.md",
        "vocabulary.md",
      ],
    },
    hostFrom(process.env, process.cwd(), Bun.version),
  ),
)(process.argv.slice(2));
