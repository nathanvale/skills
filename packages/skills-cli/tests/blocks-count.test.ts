import { expect, test } from "bun:test";
import { toolEnv } from "@repo/test-support";
import { envelopeOf, runSkills } from "./support/skills-process.ts";

test("blocks check holds 24 copies in this repository, 9 of them the Report step that ends every mode of three skills", () => {
  const ran = runSkills(["blocks", "check", "--json"], toolEnv({}));
  expect({ exitCode: ran.exitCode, envelope: envelopeOf(ran) }).toMatchObject({
    exitCode: 0,
    envelope: { result: { data: { blocks: 24 } } },
  });
});
