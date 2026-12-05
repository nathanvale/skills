import { expect, test } from "bun:test";
import { toolEnv } from "@repo/test-support";
import {
  recordingSkillFolders,
  sharedBlockSkillFolders,
} from "./support/promoted-catalog.ts";
import { envelopeOf, runSkills } from "./support/skills-process.ts";

const gateOrderSkillCount = 3;
const sharedBlocksPerDesignSkill = 3;
const reportBlocksPerRecordingSkill = 4;
const expectedBlockCount =
  gateOrderSkillCount +
  sharedBlockSkillFolders.length * sharedBlocksPerDesignSkill +
  recordingSkillFolders.length * reportBlocksPerRecordingSkill;

test("blocks check holds 34 copies in this repository, 12 of them the Report step that ends every mode of four recording skills", () => {
  const ran = runSkills(["blocks", "check", "--json"], toolEnv({}));
  expect({ exitCode: ran.exitCode, envelope: envelopeOf(ran) }).toMatchObject({
    exitCode: 0,
    envelope: { result: { data: { blocks: expectedBlockCount } } },
  });
});
