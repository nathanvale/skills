import { expect, test } from "bun:test";
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  ciTestResultsFolder,
  repositoryRoot,
  testFolder,
} from "@repo/test-support";
import {
  layoutProblems,
  testDeclarations,
  workspaceManifests,
} from "./support/workspace-layout.ts";

const formerTests: readonly (readonly [string, readonly string[], number])[] = [
  [
    "tests/add-on-start-up.test.ts",
    ["packages/skills-cli/tests/add-on-start-up.test.ts"],
    7,
  ],
  [
    "tests/changeset-action.test.ts",
    ["packages/repository-checks/tests/changeset-action.test.ts"],
    1,
  ],
  [
    "tests/claude-plugin-version.test.ts",
    ["packages/repository-checks/tests/claude-plugin-version.test.ts"],
    1,
  ],
  ["tests/cli.test.ts", ["packages/skills-cli/tests/cli.test.ts"], 1],
  [
    "tests/compaction-reground-antigravity-edge.test.ts",
    [
      "hooks/coordinator/reground/tests/compaction-reground-antigravity-edge.test.ts",
    ],
    10,
  ],
  [
    "tests/compaction-reground-antigravity.test.ts",
    [
      "hooks/coordinator/reground/tests/compaction-reground-antigravity.test.ts",
    ],
    17,
  ],
  [
    "tests/compaction-reground-rooted-file.test.ts",
    [
      "hooks/coordinator/reground/tests/compaction-reground-rooted-file.test.ts",
    ],
    5,
  ],
  [
    "tests/compaction-reground.test.ts",
    [
      "hooks/coordinator/reground/tests/compaction-reground.test.ts",
      "hooks/coordinator/reground/tests/compaction-reground-plugin-and-project.test.ts",
    ],
    44,
  ],
  [
    "tests/cv-tailor-build.test.ts",
    ["skills/productivity/cv-tailor/tests/cv-tailor-build.test.ts"],
    3,
  ],
  [
    "tests/cv-tailor-pile.test.ts",
    ["skills/productivity/cv-tailor/tests/cv-tailor-pile.test.ts"],
    1,
  ],
  [
    "tests/cv-tailor-rules.test.ts",
    ["skills/productivity/cv-tailor/tests/cv-tailor-rules.test.ts"],
    6,
  ],
  [
    "tests/cv-tailor-settings.test.ts",
    ["skills/productivity/cv-tailor/tests/cv-tailor-settings.test.ts"],
    3,
  ],
  [
    "tests/cv-tailor-text.test.ts",
    ["skills/productivity/cv-tailor/tests/cv-tailor-text.test.ts"],
    3,
  ],
  [
    "tests/floating-skill.test.ts",
    ["packages/skills-cli/tests/floating-skill.test.ts"],
    13,
  ],
  [
    "tests/git-fixture.test.ts",
    ["packages/repository-checks/tests/git-fixture.test.ts"],
    1,
  ],
  [
    "tests/google-contacts-apply-faults.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-apply-faults.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-apply-wire.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-apply-wire.test.ts",
    ],
    2,
  ],
  [
    "tests/google-contacts-cli.test.ts",
    ["skills/in-progress/google-contacts/tests/google-contacts-cli.test.ts"],
    3,
  ],
  [
    "tests/google-contacts-e2e-xdg.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-e2e-xdg.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-evidence.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-evidence.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-forged-gates.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-forged-gates.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-forged-plans.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-forged-plans.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-ledger-resolution.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-ledger-resolution.test.ts",
    ],
    2,
  ],
  [
    "tests/google-contacts-merge-names.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-merge-names.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-merge.test.ts",
    ["skills/in-progress/google-contacts/tests/google-contacts-merge.test.ts"],
    2,
  ],
  [
    "tests/google-contacts-phone-fold.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-phone-fold.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-pii-guard.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-pii-guard.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-plan-edge.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-plan-edge.test.ts",
    ],
    2,
  ],
  [
    "tests/google-contacts-protected-fields.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-protected-fields.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-read-stations.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-read-stations.test.ts",
    ],
    3,
  ],
  [
    "tests/google-contacts-readback-shapes.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-readback-shapes.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-rules.test.ts",
    ["skills/in-progress/google-contacts/tests/google-contacts-rules.test.ts"],
    6,
  ],
  [
    "tests/google-contacts-snapshot-list.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-snapshot-list.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-stub-reaping.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-stub-reaping.test.ts",
    ],
    3,
  ],
  [
    "tests/google-contacts-web-off.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-web-off.test.ts",
    ],
    2,
  ],
  [
    "tests/google-contacts-writable-roundtrip.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-writable-roundtrip.test.ts",
    ],
    1,
  ],
  [
    "tests/google-contacts-xdg-ledger.test.ts",
    [
      "skills/in-progress/google-contacts/tests/google-contacts-xdg-ledger.test.ts",
    ],
    1,
  ],
  [
    "tests/pointer-skills.test.ts",
    ["packages/repository-checks/tests/pointer-skills.test.ts"],
    6,
  ],
  [
    "tests/skills-catalog-guard.test.ts",
    ["packages/skills-cli/tests/skills-catalog-guard.test.ts"],
    5,
  ],
  [
    "tests/skills.test.ts",
    [
      "packages/skills-cli/tests/skills.test.ts",
      "skills/engineering/hello-world/tests/hello-world.test.ts",
    ],
    11,
  ],
];

const root = repositoryRoot();

function plantedCopy(prefix: string, plant: (copy: string) => void): string[] {
  const copy = testFolder(prefix);
  try {
    for (const manifest of workspaceManifests(root)) {
      mkdirSync(join(copy, manifest.folder), { recursive: true });
      cpSync(
        join(root, manifest.folder, "package.json"),
        join(copy, manifest.folder, "package.json"),
      );
    }
    plant(copy);
    return layoutProblems(copy, root);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

test("every workspace package follows the naming, private, exports and guarded-test rules, with no top-level src/ or tests/", () => {
  expect(layoutProblems(root)).toEqual([]);
});

test("each former tests/ file keeps main's test declarations in its package", () => {
  const lost = formerTests.flatMap(([former, now, declared]) => {
    const counts = now.map((path) => testDeclarations(root, path));
    const total = counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);
    return counts.includes(undefined) || total !== declared
      ? [
          `${former} -> ${now.join(" + ")}: ${String(total)} of ${String(declared)}`,
        ]
      : [];
  });
  expect(lost).toEqual([]);
  expect(formerTests).toHaveLength(40);
});

const reportPackageEntries = [
  ciTestResultsFolder,
  ".turbo",
  "bunfig.toml",
  "dist",
  "lessons",
  "node_modules",
  "package.json",
  "rule-ledger.json",
  "src",
  "tests",
];

function extraReportPackageEntries(folderPath: string): string[] {
  return readdirSync(folderPath).filter(
    (name) => !name.endsWith(".md") && !reportPackageEntries.includes(name),
  );
}

test("test-design, typescript-design, node-design and bun-design hold prose, lessons and their report CLI package only: no evals", () => {
  for (const folder of [
    "skills/engineering/test-design",
    "skills/experimental/bun-design",
    "skills/experimental/node-design",
    "skills/experimental/typescript-design",
  ])
    expect({
      folder,
      extra: extraReportPackageEntries(join(root, folder)),
    }).toEqual({ folder, extra: [] });
});

test("report CLI skill folder check ignores the CI test results folder while still refusing evals", () => {
  const copy = testFolder("layout-report-skill-");
  try {
    mkdirSync(join(copy, ciTestResultsFolder));
    mkdirSync(join(copy, "evals"));
    writeFileSync(join(copy, "SKILL.md"), "# skill\n");
    expect(extraReportPackageEntries(copy)).toEqual(["evals"]);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});

test("a planted package without private, a misnamed package and a top-level src/ are each refused", () => {
  const problems = plantedCopy("layout-planted-", (copy) => {
    const planted = join(copy, "packages", "planted", "package.json");
    mkdirSync(dirname(planted), { recursive: true });
    writeFileSync(planted, JSON.stringify({ name: "@repo/wrong-name" }));
    mkdirSync(join(copy, "src"));
  });
  expect(problems).toEqual([
    "src/ exists at the root. Repair: move its files into the package that owns them.",
    'packages/planted: package.json lacks "private": true. Repair: add it; no workspace package is published.',
    'packages/planted: package name "@repo/wrong-name" should be @repo/planted. Repair: rename it.',
  ]);
});

test("a skill listing @repo/test-support as a runtime dependency is refused", () => {
  const problems = plantedCopy("layout-runtime-", (copy) => {
    const manifest = join(
      copy,
      "skills",
      "productivity",
      "cv-tailor",
      "package.json",
    );
    writeFileSync(
      manifest,
      JSON.stringify({
        name: "@repo/cv-tailor",
        private: true,
        dependencies: { "@repo/test-support": "workspace:*" },
      }),
    );
  });
  expect(problems).toContain(
    "skills/productivity/cv-tailor: @repo/test-support is a runtime dependency. Repair: list it under devDependencies.",
  );
});
