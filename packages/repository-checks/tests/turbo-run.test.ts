import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder } from "@repo/test-support";
import { toolEnv } from "./support/tool-env.ts";

const wrapper = join(repositoryRoot(), "scripts", "turbo-run.ts");
const toolTimeout = { timeout: 60_000, killSignal: "SIGKILL" } as const;
const noisyLine = "noisy success line";
const failureLine = "planted failure";

function fixtureRepository(testScript: string): string {
  const root = testFolder("turbo-run-");
  mkdirSync(join(root, "pkgs", "fixture"), { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "turbo-run-fixture",
      private: true,
      workspaces: ["pkgs/*"],
      devEngines: { packageManager: { name: "bun", version: Bun.version } },
    }),
  );
  writeFileSync(join(root, ".gitignore"), "node_modules/\n.turbo/\n");
  writeFileSync(
    join(root, "turbo.json"),
    JSON.stringify({
      tasks: {
        test: {
          description: "Fixture test task that hashes PATH.",
          env: ["PATH"],
          outputs: [],
        },
      },
    }),
  );
  writeFileSync(
    join(root, "pkgs", "fixture", "package.json"),
    JSON.stringify({
      name: "fixture",
      private: true,
      scripts: { test: testScript },
    }),
  );
  for (const command of [
    [process.execPath, "install"],
    ["git", "init", "--quiet"],
  ])
    expect(
      Bun.spawnSync(command, { cwd: root, env: toolEnv(), ...toolTimeout })
        .exitCode,
    ).toBe(0);
  return root;
}

function runWrapper(root: string, path = toolEnv().PATH ?? "") {
  const ran = Bun.spawnSync([process.execPath, wrapper, "test"], {
    cwd: root,
    env: { ...toolEnv(), PATH: path },
    stdout: "pipe",
    stderr: "pipe",
    ...toolTimeout,
  });
  return {
    exitCode: ran.exitCode,
    stdout: ran.stdout.toString(),
    stderr: ran.stderr.toString(),
  };
}

test("on a failure the wrapper names the package, the task and a log file that holds the failure output", () => {
  const root = fixtureRepository(
    `echo ${noisyLine} && echo ${failureLine} 1>&2 && exit 1`,
  );
  try {
    const ran = runWrapper(root);
    const logFile = /^ {2}log: (\S+)$/m.exec(ran.stderr)?.[1] ?? "";
    expect({
      exitCode: ran.exitCode,
      named: /^failed: fixture test$/m.test(ran.stderr),
      logExists: existsSync(logFile),
    }).toEqual({ exitCode: 1, named: true, logExists: true });
    expect(readFileSync(logFile, "utf8")).toContain(failureLine);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a passing run keeps task output out of the agent's view", () => {
  const root = fixtureRepository(`echo ${noisyLine}`);
  try {
    const ran = runWrapper(root);
    expect({
      exitCode: ran.exitCode,
      noisy: ran.stdout.includes(noisyLine),
      failures: ran.stderr.includes("failed:"),
    }).toEqual({ exitCode: 0, noisy: false, failures: false });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function cachedTasks(stdout: string): number | undefined {
  const cached = /Cached:\s+(\d+) cached/.exec(stdout)?.[1];
  return cached === undefined ? undefined : Number(cached);
}

test("a PATH-hashing task replays from cache when bun run has prepended its node_modules/.bin folders, and misses when a real tool folder is added", () => {
  const root = fixtureRepository(`echo ${noisyLine}`);
  const shellPath = toolEnv().PATH ?? "";
  const bunRunPath = [
    join(root, "pkgs", "fixture", "node_modules", ".bin"),
    join(root, "node_modules", ".bin"),
    join(root, "..", "node_modules", ".bin"),
    shellPath,
  ].join(":");
  try {
    const first = runWrapper(root, shellPath);
    const throughBunRun = runWrapper(root, bunRunPath);
    const withToolFolder = runWrapper(root, `${shellPath}:${root}/tools`);
    expect({
      exitCodes: [
        first.exitCode,
        throughBunRun.exitCode,
        withToolFolder.exitCode,
      ],
      cached: [
        cachedTasks(first.stdout),
        cachedTasks(throughBunRun.stdout),
        cachedTasks(withToolFolder.stdout),
      ],
    }).toEqual({ exitCodes: [0, 0, 0], cached: [0, 1, 0] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
