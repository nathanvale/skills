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
