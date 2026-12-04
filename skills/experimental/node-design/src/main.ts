import { runProcess } from "agent-cli-kernel";
import { hostFrom, reportCli } from "@repo/use-records";
import ledger from "../rule-ledger.json" with { type: "json" };

await runProcess(
  reportCli(
    {
      skill: "node-design",
      ledger,
      taskKinds: [
        "cancellation-and-timeouts",
        "child-processes",
        "concurrency",
        "module-state",
        "shutdown-and-handles",
        "streams-and-buffers",
        "other",
      ],
      files: [
        "SKILL.md",
        "gates.md",
        "lessons/0001-one-timing-per-function.html",
        "lessons/0002-promise-traps-and-failure-channels.html",
        "lessons/0003-bound-buffers-and-backpressure.html",
        "lessons/0004-pipelines-and-split-chunks.html",
        "lessons/0005-races-concurrency-and-batching.html",
        "lessons/0006-timeout-is-not-cancellation.html",
        "lessons/0007-keep-the-event-loop-free.html",
        "lessons/0008-handles-listeners-and-clean-exit.html",
        "lessons/0009-graceful-shutdown-and-fail-fast.html",
        "lessons/0010-stateless-modules-and-owned-seams.html",
        "lessons/0011-ready-queues-and-channel-protocols.html",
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
