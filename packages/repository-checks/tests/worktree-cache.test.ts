import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot } from "@repo/test-support";
import { git } from "./support/git-fixture.ts";
import {
  commitPaths,
  installDependencies,
  type RepositoryCopy,
  repositoryCopy,
  rewriteJson,
  summarizedRun,
} from "./support/repository-copy.ts";
import { helloWorld } from "./support/task-ids.ts";

const zeroSetting = /^0+(?:\.0+)?\s*[a-z]*$/i;
const helloWorldBuild = ["build", "--filter=@repo/hello-world"];

function evictionProblems(config: unknown): string[] {
  const setting = (key: string): unknown =>
    typeof config === "object" && config !== null
      ? Object.getOwnPropertyDescriptor(config, key)?.value
      : undefined;
  const problems: string[] = [];
  for (const key of ["cacheMaxAge", "cacheMaxSize"]) {
    const value = setting(key);
    if (typeof value !== "string" || zeroSetting.test(value.trim()))
      problems.push(
        `turbo.json ${key} is ${JSON.stringify(value)}. Repair: set a nonzero ${key} so old cache entries are evicted at the start of each run.`,
      );
  }
  if (setting("cacheDir") !== undefined)
    problems.push(
      "turbo.json sets cacheDir. Repair: remove it, so every git worktree shares the main worktree's cache.",
    );
  return problems;
}

test("turbo.json sets nonzero cacheMaxAge and cacheMaxSize and no cacheDir", () => {
  expect(
    evictionProblems(
      JSON.parse(readFileSync(join(repositoryRoot(), "turbo.json"), "utf8")),
    ),
  ).toEqual([]);
});

test("a zero or missing eviction setting, or a cacheDir, fails the config check", () => {
  expect(
    [
      { cacheMaxAge: "0", cacheMaxSize: "5GB" },
      { cacheMaxSize: "5GB" },
      { cacheMaxAge: "14d", cacheMaxSize: "0MB" },
      { cacheMaxAge: "14d" },
      { cacheMaxAge: "14d", cacheMaxSize: "5GB", cacheDir: ".turbo/cache" },
    ].map((config) => evictionProblems(config).length),
  ).toEqual([1, 1, 1, 1, 1]);
});

describe("a build cached in one git worktree", () => {
  let copy: RepositoryCopy;
  let second: string;
  beforeAll(() => {
    copy = repositoryCopy("worktree-cache-");
    second = join(copy.folder, "second-worktree");
    git(copy.root, "worktree", "add", "--quiet", "--detach", second, "HEAD");
    installDependencies(copy.root);
    installDependencies(second);
  });
  afterAll(() => rmSync(copy.folder, { recursive: true, force: true }));

  function secondWorktreeBuild(commit: string): readonly [string, string] {
    git(copy.root, "checkout", "--quiet", "--detach", commit);
    git(second, "checkout", "--quiet", "--detach", commit);
    const first = summarizedRun(copy.root, helloWorldBuild).tasks.get(
      helloWorld.build,
    );
    const other = summarizedRun(second, helloWorldBuild).tasks.get(
      helloWorld.build,
    );
    return [
      `${other?.cacheStatus}`,
      first?.hash === other?.hash ? "same hash" : "different hash",
    ];
  }

  test("is a cache hit in a second worktree at a different path", () => {
    expect(secondWorktreeBuild(copy.baseline)).toEqual(["HIT", "same hash"]);
  });

  test("misses in the second worktree when turbo.json sets a relative cacheDir", () => {
    git(copy.root, "checkout", "--quiet", "main");
    rewriteJson(copy.root, "turbo.json", (config) => ({
      ...config,
      cacheDir: ".turbo/cache",
    }));
    const ownCache = commitPaths(copy.root, "relative cacheDir", [
      "turbo.json",
    ]);
    expect(secondWorktreeBuild(ownCache)).toEqual(["MISS", "same hash"]);
  });
});
