import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { whileScopeHeld } from "./support/scope-holder.ts";

setDefaultTimeout(120_000);

const flakyFile = "recorded-hits/flaky-tests.json";
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

type Fixture = { readonly root: string; readonly stateHome: string };

function stableTest(): string {
  return [
    'import { expect, test } from "bun:test";',
    'test("stays green", () => {',
    "  expect(1 + 1).toBe(2);",
    "});",
    "",
  ].join("\n");
}

function alternatingTest(counter: string): string {
  return [
    'import { expect, test } from "bun:test";',
    'import { existsSync, readFileSync, writeFileSync } from "node:fs";',
    'test("alternates", () => {',
    `  const seen = existsSync(${JSON.stringify(counter)}) ? Number(readFileSync(${JSON.stringify(counter)}, "utf8")) : 0;`,
    `  writeFileSync(${JSON.stringify(counter)}, String(seen + 1));`,
    "  expect(seen % 2).toBe(0);",
    "});",
    "",
  ].join("\n");
}

function workspace(
  tests: Readonly<Record<string, string>>,
  testScript = "test-run tests",
): Fixture {
  const folder = testFolder("flaky-tests-");
  folders.push(folder);
  const root = join(folder, "repository");
  const demo = join(root, "packages", "demo");
  mkdirSync(join(demo, "tests"), { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "fixture", workspaces: ["packages/*"] }),
  );
  writeFileSync(
    join(demo, "package.json"),
    JSON.stringify({ name: "@repo/demo", scripts: { test: testScript } }),
  );
  for (const [name, text] of Object.entries(tests))
    writeFileSync(join(demo, "tests", name), text);
  const stateHome = join(folder, "state");
  return { root, stateHome };
}

function alternatingWorkspace(): Fixture {
  const folder = testFolder("flaky-counter-");
  folders.push(folder);
  return workspace({
    "stable.test.ts": stableTest(),
    "alternating.test.ts": alternatingTest(join(folder, "counter")),
  });
}

function childEnvironment(stateHome: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env))
    if (value !== undefined) env[name] = value;
  return { ...env, SKILLS_STATE_HOME: stateHome };
}

const cli = join(import.meta.dir, "..", "src", "cli.ts");

function skills(fixture: Fixture, args: readonly string[]) {
  const ran = Bun.spawnSync(
    [
      process.execPath,
      cli,
      ...args,
      ...(args.includes("--package") ? [] : ["--all"]),
      "--root",
      fixture.root,
      "--json",
    ],
    {
      env: childEnvironment(fixture.stateHome),
      stdout: "pipe",
      stderr: "pipe",
      timeout: 100_000,
      killSignal: "SIGKILL",
    },
  );
  const body: unknown = JSON.parse(ran.stdout.toString());
  return { exitCode: ran.exitCode, stderr: ran.stderr.toString(), body };
}

function messageOf(body: unknown): string {
  return String(Reflect.get(Object(body), "message"));
}

function flakyFileText(root: string): string {
  return readFileSync(join(root, flakyFile), "utf8");
}

const alternating = {
  package: "@repo/demo",
  file: "tests/alternating.test.ts",
  name: "alternates",
};

describe("skills tests flaky reports tests whose reruns disagree", () => {
  test("refuses a new flaky test, names it in the repair, and leaves the stable test out", () => {
    const fixture = alternatingWorkspace();
    const ran = skills(fixture, ["tests", "flaky"]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: {
        result: {
          commandIdentity: "skills.tests.flaky",
          causeCode: "DOMAIN_FLAKY_TESTS_NEW",
          data: {
            newFlaky: [alternating],
            stillFlaky: [],
            healed: [],
            alwaysFailing: [],
            packages: [
              { package: "@repo/demo", folder: "packages/demo", tests: 2 },
            ],
          },
        },
      },
    });
    expect(messageOf(ran.body)).toMatch(
      /Repair: for @repo\/demo tests\/alternating\.test\.ts > alternates, fix the root cause .* skills tests flaky record --package <its package> --reason/,
    );
    expect(existsSync(join(fixture.root, flakyFile))).toBe(false);
  });

  test("passes a workspace whose tests agree on every rerun", () => {
    const fixture = workspace({ "stable.test.ts": stableTest() });
    expect(skills(fixture, ["tests", "flaky"])).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          data: { newFlaky: [], stillFlaky: [], healed: [] },
        },
      },
    });
  });

  test("reports a test that fails every rerun as always failing, not flaky", () => {
    const fixture = workspace({
      "broken.test.ts": [
        'import { expect, test } from "bun:test";',
        'test("always red", () => { expect(1).toBe(2); });',
        "",
      ].join("\n"),
    });
    expect(skills(fixture, ["tests", "flaky"])).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          data: {
            newFlaky: [],
            alwaysFailing: [
              {
                package: "@repo/demo",
                file: "tests/broken.test.ts",
                name: "always red",
              },
            ],
          },
        },
      },
    });
  });

  test("refuses to rerun anything until --all or --package names the packages", () => {
    const fixture = workspace({ "stable.test.ts": stableTest() });
    const ran = Bun.spawnSync(
      [
        process.execPath,
        cli,
        "tests",
        "flaky",
        "--root",
        fixture.root,
        "--json",
      ],
      {
        env: childEnvironment(fixture.stateHome),
        stdout: "pipe",
        timeout: 30_000,
      },
    );
    const body: unknown = JSON.parse(ran.stdout.toString());
    expect({ exitCode: ran.exitCode, body }).toMatchObject({
      exitCode: 3,
      body: {
        result: {
          causeCode: "DOMAIN_FLAKY_TESTS_SCOPE_MISSING",
          repairAction:
            "pass --all to rerun every package with tests, or --package <name> for one, then run the command again.",
        },
      },
    });
  });

  test("refuses a package name no workspace package with tests has", () => {
    const fixture = workspace({ "stable.test.ts": stableTest() });
    const ran = skills(fixture, ["tests", "flaky", "--package", "@repo/none"]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_FLAKY_TESTS_PACKAGE_UNKNOWN" } },
    });
    expect(messageOf(ran.body)).toContain("@repo/none");
  });

  test("refuses a package whose bun test writes no JUnit report", () => {
    const fixture = workspace({}, "test-run missing-folder");
    const ran = skills(fixture, ["tests", "flaky"]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_FLAKY_TESTS_RUN_FAILED" } },
    });
    expect(messageOf(ran.body)).toContain("@repo/demo");
  });

  test("refuses a flaky-tests file that is not JSON", () => {
    const fixture = workspace({ "stable.test.ts": stableTest() });
    mkdirSync(join(fixture.root, "recorded-hits"));
    writeFileSync(join(fixture.root, flakyFile), "{ not json");
    const ran = skills(fixture, ["tests", "flaky"]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_FLAKY_TESTS_FILE_UNREADABLE" } },
    });
    expect(messageOf(ran.body)).toContain("Repair:");
  });
});

describe("skills tests flaky record keeps the flaky-tests file a ratchet", () => {
  test("adds a new flaky test only with a reason, then tests flaky passes it as known", () => {
    const fixture = alternatingWorkspace();
    expect(skills(fixture, ["tests", "flaky", "record"])).toMatchObject({
      exitCode: 3,
      body: {
        result: {
          causeCode: "DOMAIN_FLAKY_TESTS_REASON_MISSING",
          data: { newFlaky: [alternating] },
        },
      },
    });
    expect(existsSync(join(fixture.root, flakyFile))).toBe(false);
    expect(
      skills(fixture, [
        "tests",
        "flaky",
        "record",
        "--reason",
        "counter shared across reruns",
      ]),
    ).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          commandIdentity: "skills.tests.flaky.record",
          causeCode: "SUCCESS_COMPLETED",
          data: {
            added: ["@repo/demo tests/alternating.test.ts > alternates"],
            removed: [],
          },
        },
      },
    });
    expect(flakyFileText(fixture.root)).toBe(
      [
        "{",
        '  "tests": [',
        "    {",
        '      "package": "@repo/demo",',
        '      "file": "tests/alternating.test.ts",',
        '      "name": "alternates",',
        '      "reason": "counter shared across reruns"',
        "    }",
        "  ]",
        "}",
        "",
      ].join("\n"),
    );
    expect(skills(fixture, ["tests", "flaky"])).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          causeCode: "SUCCESS_UNCHANGED",
          data: { newFlaky: [], stillFlaky: [alternating], healed: [] },
        },
      },
    });
  });

  test("drops a listed test that stopped flaking without a reason, and keeps other packages' entries", () => {
    const fixture = workspace({ "stable.test.ts": stableTest() });
    mkdirSync(join(fixture.root, "recorded-hits"));
    const other = {
      package: "@repo/other",
      file: "tests/a.test.ts",
      name: "elsewhere",
      reason: "not rerun here",
    };
    writeFileSync(
      join(fixture.root, flakyFile),
      JSON.stringify({
        tests: [
          other,
          {
            package: "@repo/demo",
            file: "tests/stable.test.ts",
            name: "stays green",
            reason: "it used to race",
          },
        ],
      }),
    );
    expect(skills(fixture, ["tests", "flaky"])).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          data: {
            healed: [
              {
                package: "@repo/demo",
                file: "tests/stable.test.ts",
                name: "stays green",
                reason: "it used to race",
              },
            ],
          },
        },
      },
    });
    expect(skills(fixture, ["tests", "flaky", "record"])).toMatchObject({
      exitCode: 0,
      body: {
        result: {
          causeCode: "SUCCESS_COMPLETED",
          data: {
            added: [],
            removed: ["@repo/demo tests/stable.test.ts > stays green"],
          },
        },
      },
    });
    expect(JSON.parse(flakyFileText(fixture.root))).toEqual({
      tests: [other],
    });
  });

  test("refuses while another record holds the flaky-tests file", async () => {
    const fixture = workspace({ "stable.test.ts": stableTest() });
    mkdirSync(join(fixture.root, "recorded-hits"));
    const held = await whileScopeHeld(
      fixture.stateHome,
      "flaky-tests-file",
      join(
        realpathSync(join(fixture.root, "recorded-hits")),
        "flaky-tests.json",
      ),
      () => skills(fixture, ["tests", "flaky", "record"]),
    );
    expect(held).toMatchObject({
      exitCode: 3,
      body: {
        result: {
          causeCode: "DOMAIN_FLAKY_TESTS_HELD",
          handoff: { owner: "human" },
        },
      },
    });
  });

  test("refuses a flaky-tests file that is a symlink, and never writes through it", () => {
    const fixture = workspace({ "stable.test.ts": stableTest() });
    const outside = testFolder("flaky-outside-");
    folders.push(outside);
    const victim = join(outside, "victim.json");
    writeFileSync(victim, '{ "tests": [] }\n');
    mkdirSync(join(fixture.root, "recorded-hits"));
    symlinkSync(victim, join(fixture.root, flakyFile));
    const ran = skills(fixture, ["tests", "flaky", "record"]);
    expect(ran).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_FLAKY_TESTS_FILE_UNREADABLE" } },
    });
    expect(messageOf(ran.body)).toContain("is a symlink");
    expect(readFileSync(victim, "utf8")).toBe('{ "tests": [] }\n');
  });

  test("refuses when the state folder cannot take a change", () => {
    const fixture = workspace({ "stable.test.ts": stableTest() });
    writeFileSync(fixture.stateHome, "a file, not a folder");
    expect(skills(fixture, ["tests", "flaky", "record"])).toMatchObject({
      exitCode: 3,
      body: { result: { causeCode: "DOMAIN_FLAKY_TESTS_UNAVAILABLE" } },
    });
    expect(existsSync(join(fixture.root, flakyFile))).toBe(false);
  });
});
