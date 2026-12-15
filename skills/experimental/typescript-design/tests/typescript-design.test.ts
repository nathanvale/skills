import { join } from "node:path";
import { testSkillPackage } from "@repo/use-records/testing";

testSkillPackage(join(import.meta.dir, ".."), {
  counts: { decide: 7, check: 19, row: 25 },
  taskKind: "trust-boundary",
});
