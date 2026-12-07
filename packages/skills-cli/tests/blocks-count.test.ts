import { expect, test } from "bun:test";
import { recordingSkillFolders, toolEnv } from "@repo/test-support";
import { lessonSkillFolders } from "./support/promoted-catalog.ts";
import { envelopeOf, runSkills } from "./support/skills-process.ts";

const gateOrderSkillCount = 3;
const sharedBlocksPerDesignSkill = 3;
const reportBlocksPerMultiModeRecordingSkill = 4;
const reportBlocksPerSingleModeRecordingSkill = 2;
const lessonSkillSet: ReadonlySet<string> = new Set(lessonSkillFolders);
const multiModeRecordingSkillCount = recordingSkillFolders.filter((folder) =>
  lessonSkillSet.has(folder),
).length;
const singleModeRecordingSkillCount =
  recordingSkillFolders.length - multiModeRecordingSkillCount;
const expectedBlockCount =
  gateOrderSkillCount +
  lessonSkillFolders.length * sharedBlocksPerDesignSkill +
  multiModeRecordingSkillCount * reportBlocksPerMultiModeRecordingSkill +
  singleModeRecordingSkillCount * reportBlocksPerSingleModeRecordingSkill;

test("blocks check holds 36 copies in this repository, 13 of them the Report step across five recording skills", () => {
  const ran = runSkills(["blocks", "check", "--json"], toolEnv({}));
  expect({ exitCode: ran.exitCode, envelope: envelopeOf(ran) }).toMatchObject({
    exitCode: 0,
    envelope: { result: { data: { blocks: expectedBlockCount } } },
  });
});
