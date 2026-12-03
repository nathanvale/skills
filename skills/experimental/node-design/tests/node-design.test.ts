import { join } from "node:path";
import { testSkillPackage } from "@repo/use-records/testing";

testSkillPackage(join(import.meta.dir, ".."), {
  counts: { decide: 11, check: 39, row: 28 },
  taskKind: "child-processes",
});
