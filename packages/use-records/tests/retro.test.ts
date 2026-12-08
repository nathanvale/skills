import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { stateAddon } from "agent-cli-kernel/addons/state";
import { testFolder } from "@repo/test-support";
import { hostFrom } from "../src/host.ts";
import { draftEvalCommand } from "../src/retro-draft.ts";
import { pendingIdentity } from "../src/retro-pending.ts";

test("draft-eval write-failure station has a separate observable permitting a partial folder and keeps partial-folder repair", () => {
  const folder = testFolder("retro-station-");
  try {
    const draftEval = draftEvalCommand(
      { skills: ["test-design"] },
      hostFrom({ HOME: folder }, folder, "1.4.4"),
      stateAddon({ root: join(folder, "state"), report: pendingIdentity }),
    );
    const writeFailed = draftEval.stations.find(
      (entry) => entry.causeCode === "DOMAIN_RETRO_WRITE_FAILED",
    );
    const packMissing = draftEval.stations.find(
      (entry) => entry.causeCode === "DOMAIN_RETRO_PACK_MISSING",
    );
    expect(writeFailed?.independentObservable).not.toBe(
      packMissing?.independentObservable,
    );
    expect(writeFailed?.independentObservable).toContain("partial");
    expect(writeFailed?.repairAction).toContain(
      "remove the partial case folder",
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
