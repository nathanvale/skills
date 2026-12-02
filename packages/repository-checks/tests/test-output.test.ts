import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repositoryRoot, testFolder } from "@repo/test-support";

const preload = join(
  repositoryRoot(),
  "packages",
  "test-support",
  "src",
  "preload.ts",
);
const testRun = join(
  repositoryRoot(),
  "packages",
  "test-support",
  "bin",
  "test-run",
);
const childTimeout = { timeout: 60_000, killSignal: "SIGKILL" } as const;

const fixtureTests = `import { afterEach, describe, expect, test } from "bun:test";
test("passing test that logs", () => {
  console.log(["passing", "test-log-line"].join("-"));
  expect(1).toBe(1);
});
test.each([[1], [2]])("table row %p", (row) => {
  console.info(["table-row-log-line", row].join("-"));
  expect(row).toBe(1);
});
test.each([[() => "row value"]])("table row holding a function", (handler) => {
  expect(handler()).toBe("row value");
});
let markPassingStarted = () => {};
const passingStarted = new Promise<void>((resolve) => {
  markPassingStarted = resolve;
});
let markFailingLogged = () => {};
const failingLogged = new Promise<void>((resolve) => {
  markFailingLogged = resolve;
});
test.concurrent("concurrent failing test that logs", async () => {
  await passingStarted;
  console.log(["concurrent", "failing", "log-line"].join("-"));
  markFailingLogged();
  expect(1).toBe(2);
});
test.concurrent("concurrent passing test that logs", async () => {
  console.log(["concurrent", "passing", "log-line"].join("-"));
  markPassingStarted();
  await failingLogged;
});
test.concurrent(
  "concurrent test that times out",
  async () => {
    console.log(["concurrent", "timeout", "log-line"].join("-"));
    await new Promise<never>(() => {});
  },
  50,
);
describe("a failing afterEach hook", () => {
  afterEach(() => {
    throw new Error("planted afterEach failure");
  });
  test("body passes, then its afterEach hook fails", () => {
    console.log(["after-each", "failure", "log-line"].join("-"));
  });
});
describe("an afterEach hook that fails only after a failing body", () => {
  let failNextHook = false;
  afterEach(() => {
    if (failNextHook) throw new Error("planted afterEach failure after a failing body");
  });
  test.concurrent("earlier passing body that logs", () => {
    console.log(["earlier", "passing", "log-line"].join("-"));
  });
  test.concurrent("second earlier passing body that logs", () => {
    console.log(["earlier", "passing", "log-line"].join("-"));
  });
  test("failing body, then failing afterEach", () => {
    failNextHook = true;
    console.log(["failing-body", "then-hook", "log-line"].join("-"));
    expect(1).toBe(2);
  });
});
describe("a callback afterEach hook that fails", () => {
  afterEach((done) => {
    done(new Error("planted callback afterEach failure"));
  });
  test("body passes, then its callback afterEach fails", () => {
    console.log(["callback-hook", "failure", "log-line"].join("-"));
  });
});
describe("concurrent bodies whose first afterEach fails", () => {
  let hookCalls = 0;
  afterEach(() => {
    hookCalls += 1;
    if (hookCalls === 1) throw new Error("planted first afterEach failure");
  });
  let markLaterPassed = () => {};
  const laterPassed = new Promise<void>((resolve) => {
    markLaterPassed = resolve;
  });
  test.concurrent("concurrent body that finishes last", async () => {
    await laterPassed;
    console.log(["concurrent-last", "passing", "log-line"].join("-"));
  });
  test.concurrent("concurrent body that finishes first", () => {
    console.log(["concurrent-first", "passing", "log-line"].join("-"));
    markLaterPassed();
  });
});
test("failing test that logs", async () => {
  console.log(["failing", "test-log-line"].join("-"));
  await Promise.resolve();
  expect(1).toBe(2);
});
`;

function fixturePackage(): string {
  const folder = testFolder("test-output-");
  writeFileSync(
    join(folder, "bunfig.toml"),
    `[test]\npreload = [${JSON.stringify(preload)}]\n`,
  );
  writeFileSync(join(folder, "fixture.test.ts"), fixtureTests);
  return folder;
}

function run(command: string[], cwd: string, env: Record<string, string>) {
  const child = Bun.spawnSync(command, {
    cwd,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
    ...childTimeout,
  });
  return {
    exitCode: child.exitCode,
    output: `${child.stdout.toString()}${child.stderr.toString()}`,
  };
}

test("a passing test's console output is held back and a failing test's is printed", () => {
  const folder = fixturePackage();
  const { exitCode, output } = run(
    [process.execPath, "test", "fixture.test.ts"],
    folder,
    {},
  );
  expect(exitCode).toBe(1);
  expect(output).toContain("failing-test-log-line");
  expect(output).toContain("table-row-log-line-2");
  expect(output).not.toContain("table-row-log-line-1");
  expect(output).not.toContain("passing-test-log-line");
  expect(output).toContain("concurrent-failing-log-line");
  expect(output).not.toContain("concurrent-passing-log-line");
  expect(output).not.toContain("(fail) table row holding a function");
  expect(output).toContain(
    'Console output held from test "concurrent test that times out"',
  );
  expect(output).toContain("concurrent-timeout-log-line");
  expect(output).toContain("after-each-failure-log-line");
  expect(output).toContain("failing-body-then-hook-log-line");
  expect(output).not.toContain("earlier-passing-log-line");
  expect(output).toContain("callback-hook-failure-log-line");
  expect(output).not.toContain("concurrent-last-passing-log-line");
  expect(output).toMatch(/^ 8 pass\n 7 fail\n 1 error$/m);
});

test("test-run writes a JUnit report under CI and none outside it", () => {
  const ciFolder = fixturePackage();
  const localFolder = fixturePackage();
  const report = (folder: string) => join(folder, ".test-results", "junit.xml");

  expect(
    run([testRun, "fixture.test.ts"], ciFolder, { CI: "true" }).exitCode,
  ).toBe(1);
  expect(
    run([testRun, "fixture.test.ts"], localFolder, { CI: "" }).exitCode,
  ).toBe(1);

  expect(readFileSync(report(ciFolder), "utf8")).toContain(
    'name="failing test that logs"',
  );
  expect(existsSync(report(localFolder))).toBe(false);
});
