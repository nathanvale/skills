import { join } from "node:path";
import { testSkillPackage } from "@repo/use-records/testing";

testSkillPackage(join(import.meta.dir, ".."), {
  decide: 7,
  check: 14,
  row: 23,
});
