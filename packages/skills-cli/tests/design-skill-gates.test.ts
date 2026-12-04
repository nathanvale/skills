import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot } from "@repo/test-support";

const designSkillGatesFolders = [
  "skills/experimental/bun-design",
  "skills/experimental/node-design",
  "skills/experimental/swift-design",
  "skills/experimental/typescript-design",
] as const;

const gatesLeadPrefix =
  "A gate holds a decision better than review does. Propose each one below that the repository lacks.";
const gatesOrderHeader =
  "Choose each gate from the cheapest tool that already owns the check, in this order:";

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

function gatesShapeIssues(markdown: string): string[] {
  const lines = markdown.trimEnd().split(/\r?\n/);
  const issues: string[] = [];
  if (lines[0] !== "# Gates") {
    issues.push("missing-heading");
  }
  if (!lines.some((line) => line.startsWith(gatesLeadPrefix))) {
    issues.push("missing-lead");
  }
  const orderIndex = lines.indexOf(gatesOrderHeader);
  const numberedOwners =
    orderIndex === -1
      ? []
      : lines
          .slice(orderIndex + 1)
          .filter((line) => /^\d+\.\s+\*\*[^*]+\*\*/.test(line));
  if (orderIndex === -1 || numberedOwners.length < 2) {
    issues.push("missing-owner-order");
  }
  const neverIndex = lines.findIndex(
    (line) => line.startsWith("Never ") && line.includes("For example,"),
  );
  if (neverIndex === -1 || (orderIndex !== -1 && neverIndex < orderIndex)) {
    issues.push("missing-never-rule");
  }
  const bulletStart =
    neverIndex !== -1 ? neverIndex + 1 : Math.max(orderIndex + 1, 0);
  const bulletsAfterNever = lines
    .slice(bulletStart)
    .filter((line) => /^- [^:]+:/.test(line));
  if (bulletsAfterNever.length === 0) {
    issues.push("missing-gate-bullets");
  }
  return issues;
}

test("for 30 generated gates documents, shape validation isolates each missing section and every design skill gates.md matches the shape", () => {
  const random = seededRandom(20_261_205);
  const ownerPool = [
    "Compiler",
    "Lint",
    "Test",
    "Fallow",
    "Release verification",
  ];
  for (let sample = 0; sample < 30; sample += 1) {
    const ownerCount = Math.floor(random() * 3) + 2;
    const owners = ownerPool.slice(0, ownerCount);
    const ordered = owners.map(
      (owner, index) =>
        `${String(index + 1)}. **${owner}:** checks owned by ${owner}.`,
    );
    const bullets = owners.map((owner) => `- ${owner}: check ${owner} rule.`);
    const neverLine =
      "Never duplicate a cheaper gate. For example, keep compiler checks in the compiler.";

    const valid = [
      "# Gates",
      "",
      gatesLeadPrefix,
      "",
      gatesOrderHeader,
      "",
      ...ordered,
      "",
      neverLine,
      "",
      ...bullets,
    ].join("\n");

    expect(gatesShapeIssues(valid)).toEqual([]);
    expect(gatesShapeIssues(valid.replace("# Gates", "# Other"))).toEqual([
      "missing-heading",
    ]);
    expect(
      gatesShapeIssues(valid.replace(gatesLeadPrefix, "Some other lead.")),
    ).toEqual(["missing-lead"]);
    expect(
      gatesShapeIssues(valid.replace(gatesOrderHeader, "Unordered list:")),
    ).toEqual(["missing-owner-order"]);
    expect(
      gatesShapeIssues(valid.replace(neverLine, "Avoid duplication.")),
    ).toEqual(["missing-never-rule"]);
    expect(
      gatesShapeIssues(
        [
          "# Gates",
          "",
          gatesLeadPrefix,
          "",
          gatesOrderHeader,
          "",
          ...ordered,
          "",
          neverLine,
        ].join("\n"),
      ),
    ).toEqual(["missing-gate-bullets"]);
  }

  const root = repositoryRoot();
  for (const folder of designSkillGatesFolders) {
    const text = readFileSync(join(root, folder, "gates.md"), "utf8");
    expect({ folder, issues: gatesShapeIssues(text) }).toEqual({
      folder,
      issues: [],
    });
  }
});
