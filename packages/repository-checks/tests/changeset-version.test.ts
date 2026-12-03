import { expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder, toolEnv } from "@repo/test-support";
import { rootBin } from "./support/tool-env.ts";
import { workspaceManifests } from "./support/workspace-layout.ts";

const toolTimeout = { timeout: 60_000, killSignal: "SIGKILL" } as const;
const repositoryUrl = "https://github.com/nathanvale/skills";
const pullRequestNumber = 7;
const fixtureAuthor = {
  login: "fixture",
  url: "https://github.com/fixture",
} as const;

function versionOf(folder: string): unknown {
  return Reflect.get(
    Object(JSON.parse(readFileSync(join(folder, "package.json"), "utf8"))),
    "version",
  );
}

function run(cwd: string, command: readonly string[]) {
  return Bun.spawnSync([...command], {
    cwd,
    env: { ...toolEnv(), GITHUB_TOKEN: "" },
    stdout: "pipe",
    stderr: "pipe",
    ...toolTimeout,
  });
}

function commitAll(cwd: string, message: string): number {
  return run(cwd, [
    "git",
    "-c",
    "user.name=fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "--quiet",
    "-m",
    message,
  ]).exitCode;
}

function commitRecord(sha: string) {
  return {
    commitUrl: `${repositoryUrl}/commit/${sha}`,
    associatedPullRequests: {
      nodes: [
        {
          number: pullRequestNumber,
          url: `${repositoryUrl}/pull/${String(pullRequestNumber)}`,
          mergedAt: "2026-12-01T00:00:00Z",
          author: fixtureAuthor,
        },
      ],
    },
    author: { user: fixtureAuthor },
  };
}

function gitHubStub(asked: string[]) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const query = String(Reflect.get(Object(await request.json()), "query"));
      const commits = [
        ...query.matchAll(/commit__(?<sha>[0-9a-f]+):/g),
      ].flatMap((match) =>
        match.groups?.sha === undefined ? [] : [match.groups.sha],
      );
      asked.push(...commits);
      return Response.json({
        data: {
          repo__0: Object.fromEntries(
            commits.map((sha) => [`commit__${sha}`, commitRecord(sha)]),
          ),
        },
      });
    },
  });
}

async function versionAgainst(cwd: string, graphqlUrl: string) {
  const versioning = Bun.spawn([rootBin("changeset"), "version"], {
    cwd,
    env: {
      ...toolEnv(),
      GITHUB_TOKEN: "fixture-token",
      GITHUB_GRAPHQL_URL: graphqlUrl,
    },
    stdout: "pipe",
    stderr: "pipe",
    ...toolTimeout,
  });
  const exitCode = await versioning.exited;
  return {
    exitCode,
    stderr: exitCode === 0 ? "" : await new Response(versioning.stderr).text(),
  };
}

test("changeset version writes a root CHANGELOG.md entry that links its pull request and commit, with no thanks line, and bumps only the root plugin version, never a private @repo package", async () => {
  const copy = testFolder("changeset-version-");
  const asked: string[] = [];
  const gitHub = gitHubStub(asked);
  try {
    const root = repositoryRoot();
    const packages = workspaceManifests(root);
    mkdirSync(join(copy, ".changeset"));
    for (const { folder } of packages)
      mkdirSync(join(copy, folder), { recursive: true });
    for (const file of [
      "package.json",
      "bun.lock",
      join(".changeset", "config.json"),
      ...packages.map(({ folder }) => join(folder, "package.json")),
    ])
      cpSync(join(root, file), join(copy, file));
    const rootBefore = versionOf(copy);
    expect(run(copy, ["git", "init", "--quiet"]).exitCode).toBe(0);
    expect(
      run(copy, [
        "git",
        "add",
        "--",
        "package.json",
        "bun.lock",
        ".changeset",
        "skills",
        "hooks",
        "packages",
      ]).exitCode,
    ).toBe(0);
    expect(commitAll(copy, "baseline")).toBe(0);
    writeFileSync(
      join(copy, ".changeset", "root-change.md"),
      '---\n"skills": minor\n---\n\nA plugin change.\n',
    );
    writeFileSync(
      join(copy, ".changeset", "package-change.md"),
      `---\n${packages.map(({ name }) => `"${String(name)}": minor\n`).join("")}---\n\nA package change.\n`,
    );
    expect(run(copy, ["git", "add", "--", ".changeset"]).exitCode).toBe(0);
    expect(commitAll(copy, "changesets")).toBe(0);
    const changesetCommit = run(copy, ["git", "rev-parse", "HEAD"])
      .stdout.toString()
      .trim();
    expect(changesetCommit).toMatch(/^[0-9a-f]{40}$/);
    expect(
      await versionAgainst(copy, new URL("graphql", gitHub.url).href),
    ).toEqual({ exitCode: 0, stderr: "" });
    const rootVersion = versionOf(copy);
    const changelog = readFileSync(join(copy, "CHANGELOG.md"), "utf8");
    expect({
      rootChanged: rootVersion !== rootBefore,
      rootHeading: changelog.includes(`## ${String(rootVersion)}\n`),
      rootEntry: changelog.includes(
        `- [#7](https://github.com/nathanvale/skills/pull/7) [\`${changesetCommit.slice(0, 7)}\`](https://github.com/nathanvale/skills/commit/${changesetCommit}) - A plugin change.`,
      ),
      thanks: changelog.includes("Thanks"),
      askedGitHubFor: asked.includes(changesetCommit),
      packageEntry: changelog.includes("A package change."),
      packagesBumped: packages
        .filter(({ folder }) => versionOf(join(copy, folder)) !== "0.0.0")
        .map(({ name }) => name),
      packageChangelogs: packages
        .filter(({ folder }) => existsSync(join(copy, folder, "CHANGELOG.md")))
        .map(({ name }) => name),
    }).toEqual({
      rootChanged: true,
      rootHeading: true,
      rootEntry: true,
      thanks: false,
      askedGitHubFor: true,
      packageEntry: false,
      packagesBumped: [],
      packageChangelogs: [],
    });
  } finally {
    await gitHub.stop(true);
    rmSync(copy, { recursive: true, force: true });
  }
});
