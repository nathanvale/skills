import { hostFrom, runReportProcess } from "@repo/use-records";
import ledger from "../rule-ledger.json" with { type: "json" };

await runReportProcess(
  {
    skill: "bun-design",
    ledger,
    taskKinds: [
      "bun-shell",
      "bun-test",
      "bun-upgrades",
      "env-and-entry",
      "files-and-streams",
      "spawn",
      "timers-and-probes",
      "workers",
      "other",
    ],
    files: [
      "SKILL.md",
      "gates.md",
      "lessons/0001-spawn-env-streams-and-exits.html",
      "lessons/0002-bun-shell-boundaries-and-safety.html",
      "lessons/0003-pipe-flushing-and-durable-files.html",
      "lessons/0004-workers-readiness-and-deadlines.html",
      "lessons/0005-timers-probes-and-keep-alive.html",
      "lessons/0006-env-entry-guards-and-modules.html",
      "lessons/0007-bun-test-timers-handles-and-mocks.html",
      "lessons/0008-pinning-bun-build-and-upgrades.html",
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
  process.argv.slice(2),
);
