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
        "lessons/0001-hermetic-tests-presubmit-post-submit.html",
        "lessons/0002-table-driven-and-property-based-tests.html",
        "lessons/0003-crash-consistency-and-durable-state.html",
        "lessons/0004-testing-races-and-concurrency.html",
        "lessons/0005-testing-time-and-injecting-a-clock.html",
        "lessons/0006-testing-command-line-processes.html",
        "lessons/0007-in-process-tests-at-the-public-seam.html",
        "lessons/0008-wrapping-tools-you-do-not-own.html",
        "lessons/0009-reading-stored-data-through-a-reader-seam.html",
        "lessons/0010-fault-seeding-and-proving-red.html",
        "lessons/0011-mutation-testing-and-suite-strength.html",
        "lessons/0012-eradicating-flaky-tests.html",
        "lessons/0013-when-to-delete-a-redundant-test.html",
        "lessons/0014-the-five-line-test-brief.html",
        "lessons/0015-tautological-tests-and-independent-oracles.html",
        "lessons/0016-test-doubles-stub-fake-spy-mock.html",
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
