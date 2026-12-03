import { join } from "node:path";
import { testSkillPackage } from "@repo/use-records/testing";

testSkillPackage(join(import.meta.dir, ".."), {
  counts: { decide: 7, check: 14, row: 23 },
  taskKind: "trust-boundary",
});
