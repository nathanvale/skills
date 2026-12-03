import { join } from "node:path";
import { testSkillPackage } from "@repo/use-records/testing";

testSkillPackage(join(import.meta.dir, ".."), {
  counts: { decide: 13, check: 12, row: 49 },
  taskKind: "durable-state",
});
