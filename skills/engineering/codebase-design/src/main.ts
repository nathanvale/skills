import { hostFrom, runReportProcess } from "@repo/use-records";
import ledger from "../rule-ledger.json" with { type: "json" };

await runReportProcess(
  {
    skill: "codebase-design",
    ledger,
    taskKinds: [
      "interface-design",
      "deepening",
      "seam-placement",
      "testability",
      "other",
    ],
    files: ["DEEPENING.md", "DESIGN-IT-TWICE.md", "SKILL.md", "report.md"],
  },
  hostFrom(process.env, process.cwd(), Bun.version),
  process.argv.slice(2),
);
