import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { testFolder } from "@repo/test-support";
import { runCli } from "./support/run-cli.ts";

setDefaultTimeout(60_000);

function git(root: string, ...args: string[]): void {
  const ran = Bun.spawnSync(["git", "-C", root, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (ran.exitCode !== 0)
    throw new Error(`git ${args.join(" ")}: ${ran.stderr.toString()}`);
}

function write(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function commitAll(root: string, message: string): void {
  git(root, "add", "--all");
  git(
    root,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.invalid",
    "commit",
    "--quiet",
    "--no-verify",
    "-m",
    message,
  );
}

function withBranch(run: (root: string) => void): void {
  const root = testFolder("changesets-gate-");
  try {
    git(root, "init", "--quiet", "--initial-branch=main");
    write(root, "README.md", "fixture\n");
    write(root, "packages/demo/src/main.ts", "export const a = 1;\n");
    write(root, ".changeset/README.md", "changesets\n");
    commitAll(root, "base");
    git(root, "switch", "--quiet", "-c", "feature");
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function gate(root: string, base = "main") {
  return runCli(["changesets", "gate", "--root", root, "--base", base]);
}

test("changesets gate refuses a committed package-source change without a changeset", () => {
  withBranch((root) => {
    write(root, "packages/demo/src/main.ts", "export const a = 2;\n");
    commitAll(root, "change source");
    const ran = gate(root);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_CHANGESET_MISSING" } },
    });
    expect(ran.message).toContain(
      'changes 1 gated path(s) (first: "packages/demo/src/main.ts") and adds no changeset',
    );
  });
});

test("changesets gate refuses an uncommitted package.json change without a changeset", () => {
  withBranch((root) => {
    write(root, "packages/demo/package.json", "{}\n");
    git(root, "add", "packages/demo/package.json");
    expect(gate(root)).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_CHANGESET_MISSING" } },
    });
  });
});

test("changesets gate passes a package-source change that adds a changeset", () => {
  withBranch((root) => {
    write(root, "packages/demo/src/main.ts", "export const a = 2;\n");
    write(root, ".changeset/demo.md", "---\n---\n\nDemo.\n");
    commitAll(root, "change source with changeset");
    expect(gate(root)).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          data: { gatedPaths: 1, changesets: [".changeset/demo.md"] },
        },
      },
    });
  });
});

test("changesets gate counts an untracked changeset that bun changeset add just wrote", () => {
  withBranch((root) => {
    write(root, "packages/demo/src/main.ts", "export const a = 2;\n");
    commitAll(root, "change source");
    write(root, ".changeset/untracked-demo.md", "---\n---\n\nDemo.\n");
    expect(gate(root)).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          data: { changesets: [".changeset/untracked-demo.md"] },
        },
      },
    });
  });
});

test("changesets gate does not count the changesets README as a changeset", () => {
  withBranch((root) => {
    write(root, "packages/demo/src/main.ts", "export const a = 2;\n");
    write(root, ".changeset/README.md", "changed\n");
    commitAll(root, "readme only");
    expect(gate(root)).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_CHANGESET_MISSING" } },
    });
  });
});

test("changesets gate passes a branch that changes no gated path", () => {
  withBranch((root) => {
    write(root, "README.md", "prose\n");
    commitAll(root, "prose");
    expect(gate(root)).toMatchObject({
      exitCode: 0,
      body: { result: { data: { gatedPaths: 0, changesets: [] } } },
    });
  });
});

test("changesets gate refuses a base ref git cannot resolve", () => {
  withBranch((root) => {
    const ran = gate(root, "origin/missing");
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_CHANGESETS_GIT_FAILED" } },
    });
    expect(ran.message).toContain(
      "Repair: fetch origin/missing with full history",
    );
  });
});
