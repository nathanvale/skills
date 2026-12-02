import { expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { runCli } from "./support/run-cli.ts";

setDefaultTimeout(120_000);

function withFolder(run: (folder: string) => void): void {
  const folder = testFolder("skills-prune-");
  try {
    run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function prune(folder: string, name: string, out: string) {
  return runCli(["prune", name, `--out-dir=${out}`], {
    SKILLS_STATE_DIR: join(folder, "state"),
  });
}

test("prune writes the package and its runtime dependencies, and leaves out the build and test tooling", () => {
  withFolder((folder) => {
    const out = join(folder, "out");
    expect(prune(folder, "@repo/hello-world", out)).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          commandIdentity: "skills.prune",
          causeCode: "SUCCESS_COMPLETED",
          data: { package: "@repo/hello-world", outDir: out },
        },
      },
    });
    expect(
      [
        "skills/engineering/hello-world/package.json",
        "packages/bundler",
        "packages/test-support",
      ].map((path) => existsSync(join(out, path))),
    ).toEqual([true, false, false]);
  });
});

test("prune hands turbo's refusal back for a package the workspace does not hold", () => {
  withFolder((folder) => {
    const ran = prune(folder, "@repo/no-such-package", join(folder, "out"));
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_PRUNE_FAILED" } },
    });
    expect(ran.message).toContain("@repo/no-such-package");
  });
});

test("prune pending lists no unfinished prune after a clean run", () => {
  withFolder((folder) => {
    prune(folder, "@repo/hello-world", join(folder, "out"));
    expect(
      runCli(["prune", "pending"], { SKILLS_STATE_DIR: join(folder, "state") }),
    ).toMatchObject({
      exitCode: 0,
      body: { result: { data: { unfinished: [] } } },
    });
  });
});

test("prune refuses a package name that starts with a dash before turbo runs", () => {
  withFolder((folder) => {
    expect(
      runCli(["prune", "--", "-x"], {
        SKILLS_STATE_DIR: join(folder, "state"),
      }),
    ).toMatchObject({ exitCode: 2 });
  });
});
