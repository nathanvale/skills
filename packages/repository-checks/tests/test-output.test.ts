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
test("failing test that logs a value it later changes", () => {
  const state = { phase: ["phase", "at-log-time"].join("-") };
  console.log(state);
  console.info(["%s", "scored", "%d"].join(" "), ["format", "name"].join("-"), 42);
  state.phase = ["phase", "after-the-log"].join("-");
  expect(1).toBe(2);
});
let seed = 20261204;
function next(limit: number): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
  return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
}
function generated(depth: number): unknown {
  const kind = next(depth > 2 ? 4 : 7);
  if (kind === 0) return next(1000);
  if (kind === 1) return ["text", next(1000)].join("-");
  if (kind === 2) return next(2) === 0;
  if (kind === 3) return null;
  const children = Array.from({ length: 1 + next(3) }, () => generated(depth + 1));
  if (kind === 4) return children;
  if (kind === 5) return new Map(children.map((child, index) => [index, child]));
  return Object.fromEntries(children.map((child, index) => [["key", index].join(""), child]));
}
function changeAfterLog(value: unknown): void {
  const changed = ["changed", "after", "log"].join("-");
  if (Array.isArray(value)) {
    value.forEach(changeAfterLog);
    value.push(changed);
  } else if (value instanceof Map) {
    value.forEach(changeAfterLog);
    value.set(changed, changed);
  } else if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(changeAfterLog);
    Object.assign(value, { [changed]: changed });
  }
}
const generatedRows = Array.from({ length: 40 }, (unused, row) => [
  ["generated-row", row].join("-"),
  generated(0),
  generated(0),
]);
function logGeneratedRows(block: string): void {
  console.log([block, "begin"].join("-"));
  for (const row of generatedRows) console.log(...row);
  console.log([block, "end"].join("-"));
}
logGeneratedRows("direct");
test("failing test that logs generated values it later changes", () => {
  logGeneratedRows("replayed");
  generatedRows.forEach(changeAfterLog);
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
  expect(output).toMatch(/^ 8 pass\n 9 fail\n 1 error$/m);
});

function loggedBlock(output: string, block: string): string {
  const begin = output.indexOf(`${block}-begin\n`);
  const end = output.indexOf(`${block}-end\n`);
  expect(begin).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(begin);
  return output.slice(begin + `${block}-begin\n`.length, end);
}

test("a failing test's replay shows each value as it was when logged", () => {
  const { output } = run(
    [process.execPath, "test", "fixture.test.ts"],
    fixturePackage(),
    {},
  );
  expect(output).toContain('phase: "phase-at-log-time"');
  expect(output).not.toContain("phase-after-the-log");
  expect(output).toContain("format-name scored 42");
});

test("a failing test's replay of generated values matches what the console printed before they changed", () => {
  const { output } = run(
    [process.execPath, "test", "fixture.test.ts"],
    fixturePackage(),
    {},
  );
  const direct = loggedBlock(output, "direct");
  expect(direct).toContain("generated-row-0 ");
  expect(direct).toContain("generated-row-39 ");
  expect(direct).toContain("Map(");
  expect(direct).toContain("key0: ");
  expect(direct).not.toContain("changed-after-log");
  expect(loggedBlock(output, "replayed")).toBe(direct);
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
