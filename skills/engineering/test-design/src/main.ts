import { runProcess } from "agent-cli-kernel";
import { hostFrom, reportCli } from "@repo/use-records";
import ledger from "../rule-ledger.json" with { type: "json" };

await runProcess(
  reportCli(
    {
      skill: "test-design",
      ledger,
      taskKinds: [
        "cli-process",
        "concurrency",
        "durable-state",
        "fixtures-and-doubles",
        "harness",
        "time",
        "unit-logic",
        "other",
      ],
      files: [
        "SKILL.md",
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
