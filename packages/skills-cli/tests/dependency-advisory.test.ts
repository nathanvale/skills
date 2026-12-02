import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  dependencyAdvisoryFindings,
  readAuditReport,
  readWhyTrees,
} from "../src/doctor/dependency-advisory.ts";
import type { BunRun } from "../src/doctor/bun-audit.ts";
import type { ProgramOutput } from "../src/doctor/dependency-advisory.ts";
import { inspectDependencyAdvisories } from "../src/doctor/bun-audit.ts";

const capturedAudit = `{"cross-spawn":[{"id":1250823,"url":"https://github.com/advisories/GHSA-ghv9-86vm-4v8m","title":"cross-spawn: Command injection on Windows when spawning batch files","severity":"critical","vulnerable_versions":">=7.0.0 <7.1.0","cwe":["CWE-78"],"cvss":{"score":0,"vectorString":null}}],"nanoid":[{"id":1139427,"url":"https://github.com/advisories/GHSA-2v37-7h3g-55p8","title":"nanoid: custom generators can loop indefinitely when size is zero","severity":"high","vulnerable_versions":"<3.3.18","cwe":["CWE-835"],"cvss":{"score":5.9,"vectorString":"CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:N/I:N/A:H"}}]}
`;

const capturedWhyCrossSpawn = `cross-spawn@7.0.6
  └─ eslint@10.15.0 (requires ^7.0.6)
     ├─ dev plant (requires 10.15.0)
     └─ peer @eslint-community/eslint-utils@4.10.1 (requires ^6.0.0 || ^7.0.0 || >=8.0.0)
        └─ eslint@10.15.0 (requires ^4.8.0)
           └─ *circular

`;

const capturedWhyNanoid = `nanoid@3.3.17
  └─ dev plant (requires 3.3.17)

`;

const capturedWhyWhich = `which@2.0.2
  └─ cross-spawn@7.0.6 (requires ^2.0.1)
     └─ eslint@10.15.0 (requires ^7.0.6)
        ├─ dev plant (requires 10.15.0)
        └─ peer @eslint-community/eslint-utils@4.10.1 (requires ^6.0.0 || ^7.0.0 || >=8.0.0)
           └─ eslint@10.15.0 (requires ^4.8.0)
              └─ *circular

`;

const plantedWhichAdvisory = `{"which":[{"id":1,"url":"https://github.com/advisories/GHSA-test-only","title":"which: planted advisory","severity":"high","vulnerable_versions":"<3.0.0","cwe":[],"cvss":{"score":7,"vectorString":null}}],"left-pad":[{"id":2,"url":"https://github.com/advisories/GHSA-test-low","title":"left-pad: planted moderate advisory","severity":"moderate","vulnerable_versions":"<9.0.0","cwe":[],"cvss":{"score":4,"vectorString":null}}]}`;

const capturedOfflineStderr =
  "Error: POST http://127.0.0.1:9/-/npm/v1/security/advisories/bulk - ConnectionRefused\n";

function messages(findings: readonly { readonly message: string }[]) {
  return findings.map((finding) => finding.message);
}

function fakeBun(answers: ReadonlyMap<string, ProgramOutput>): BunRun {
  return (args) => {
    const key = args.filter((arg) => !arg.startsWith("--cwd=")).join(" ");
    const answer = answers.get(key);
    return answer === undefined
      ? Promise.reject(new Error(`unexpected bun ${key}`))
      : Promise.resolve(answer);
  };
}

describe("the dependency advisory check", () => {
  test("names eslint as the direct dependency that brings in a critical cross-spawn", () => {
    const report = readAuditReport({
      stdout: capturedAudit,
      stderr: "",
      exitCode: 1,
    });
    const findings = dependencyAdvisoryFindings(report, {
      "cross-spawn": readWhyTrees(capturedWhyCrossSpawn),
      nanoid: readWhyTrees(capturedWhyNanoid),
    });
    expect(messages(findings)).toEqual([
      "[dependency-advisory] cross-spawn 7.0.6 (critical) comes in through eslint. Repair: update eslint, or override cross-spawn to a patched version.",
      "[dependency-advisory] nanoid 3.3.17 (high) is a direct dependency. Repair: update nanoid to a patched version.",
    ]);
  });

  test("walks two levels, which to cross-spawn to eslint, instead of naming the immediate dependent", () => {
    const report = readAuditReport({
      stdout: plantedWhichAdvisory,
      stderr: "",
      exitCode: 1,
    });
    const findings = dependencyAdvisoryFindings(report, {
      which: readWhyTrees(capturedWhyWhich),
    });
    expect(findings).toEqual([
      {
        kind: "advisory",
        packageName: "which",
        versions: ["2.0.2"],
        severity: "high",
        directDependency: false,
        bringsIn: ["eslint"],
        advisoryUrls: ["https://github.com/advisories/GHSA-test-only"],
        message:
          "[dependency-advisory] which 2.0.2 (high) comes in through eslint. Repair: update eslint, or override which to a patched version.",
      },
    ]);
  });

  test("stays quiet on a clean tree and ignores moderate and low advisories", () => {
    expect(
      dependencyAdvisoryFindings(
        readAuditReport({ stdout: "{}", stderr: "", exitCode: 0 }),
        {},
      ),
    ).toEqual([]);
    const lowOnly = `{"left-pad":[{"severity":"moderate","url":"u1","vulnerable_versions":"<9"}],"tiny":[{"severity":"low","url":"u2","vulnerable_versions":"<1"}]}`;
    expect(
      dependencyAdvisoryFindings(
        readAuditReport({ stdout: lowOnly, stderr: "", exitCode: 1 }),
        {},
      ),
    ).toEqual([]);
  });

  test("reports one finding with its cause and repair when the audit prints no JSON", () => {
    const findings = dependencyAdvisoryFindings(
      readAuditReport({
        stdout: "",
        stderr: capturedOfflineStderr,
        exitCode: 1,
      }),
      {},
    );
    expect(messages(findings)).toEqual([
      "[dependency-advisory] bun audit could not run: Error: POST http://127.0.0.1:9/-/npm/v1/security/advisories/bulk - ConnectionRefused. Repair: run bun audit in the repository root to see the error (offline: check the connection to the npm registry), then run bun run doctor again.",
    ]);
    expect(
      messages(
        dependencyAdvisoryFindings(
          readAuditReport({ stdout: "{not json", stderr: "", exitCode: 1 }),
          {},
        ),
      ),
    ).toEqual([
      "[dependency-advisory] bun audit could not run: its output is not a JSON report ({not json). Repair: run bun audit in the repository root to see the error (offline: check the connection to the npm registry), then run bun run doctor again.",
    ]);
  });

  test("says so when bun why names no direct dependency", () => {
    const findings = dependencyAdvisoryFindings(
      readAuditReport({ stdout: capturedAudit, stderr: "", exitCode: 1 }),
      { "cross-spawn": [], nanoid: readWhyTrees(capturedWhyNanoid) },
    );
    expect(messages(findings)[0]).toBe(
      "[dependency-advisory] cross-spawn (critical) is installed, but bun why names no direct dependency that brings it in. Repair: run bun why cross-spawn, then update the dependency it names.",
    );
  });
});

describe("reading bun why trees", () => {
  const severeX = `{"x":[{"severity":"high","url":"u","vulnerable_versions":"<2.0.0"}]}`;

  function findingFor(tree: string) {
    return dependencyAdvisoryFindings(
      readAuditReport({ stdout: severeX, stderr: "", exitCode: 1 }),
      { x: readWhyTrees(tree) },
    );
  }

  test("names every direct dependency that brings the package in, at any depth", () => {
    expect(
      messages(
        findingFor(`x@1.0.0
  ├─ a@1.0.0 (requires ^1.0.0)
  │  └─ dev project (requires 1.0.0)
  └─ b@1.0.0 (requires ^1.0.0)
     └─ c@1.0.0 (requires ^1.0.0)
        └─ project (requires 1.0.0)

`),
      ),
    ).toEqual([
      "[dependency-advisory] x 1.0.0 (high) comes in through a and c. Repair: update a and c, or override x to a patched version.",
    ]);
  });

  test("does not walk peer edges, because a peer dependent does not install the package", () => {
    expect(
      findingFor(`x@1.0.0
  ├─ a@1.0.0 (requires ^1.0.0)
  │  └─ dev project (requires 1.0.0)
  └─ peer p@1.0.0 (requires ^1.0.0)
     └─ dev project (requires 1.0.0)

`),
    ).toMatchObject([{ directDependency: false, bringsIn: ["a"] }]);
  });

  test("reads a coloured tree, as bun why prints when FORCE_COLOR is set", () => {
    const coloured = capturedWhyCrossSpawn
      .replace("cross-spawn@7.0.6", "\u001b[1mcross-spawn@7.0.6\u001b[0m")
      .replace(
        "eslint@10.15.0 (requires ^7.0.6)",
        "\u001b[1meslint\u001b[0m@10.15.0\u001b[2m (requires ^7.0.6)\u001b[0m",
      );
    expect(readWhyTrees(coloured)).toEqual(readWhyTrees(capturedWhyCrossSpawn));
  });

  test("ignores a top line that is not a name@version", () => {
    expect(
      readWhyTrees(`note: something about the lockfile
${capturedWhyNanoid}`).map((tree) => tree.name),
    ).toEqual(["nanoid"]);
  });
});

describe("the dependency advisory check through its bun runner", () => {
  test("a planted advisory fixture yields a finding that names the direct dependency", async () => {
    const report = await inspectDependencyAdvisories(
      fakeBun(
        new Map([
          [
            "audit --json",
            { stdout: plantedWhichAdvisory, stderr: "", exitCode: 1 },
          ],
          ["why which", { stdout: capturedWhyWhich, stderr: "", exitCode: 0 }],
        ]),
      ),
      "/repository",
    );
    expect(messages(report.findings)).toEqual([
      "[dependency-advisory] which 2.0.2 (high) comes in through eslint. Repair: update eslint, or override which to a patched version.",
    ]);
  });

  test("runs bun in the repository root it is given", async () => {
    const seen: string[][] = [];
    await inspectDependencyAdvisories((args) => {
      seen.push([...args]);
      return Promise.resolve({ stdout: "{}", stderr: "", exitCode: 0 });
    }, "/some/repository");
    expect(seen).toEqual([["audit", "--cwd=/some/repository", "--json"]]);
  });

  test("turns a bun that cannot start into one finding instead of a crash", async () => {
    const report = await inspectDependencyAdvisories(
      () => Promise.reject(new Error("spawn failed")),
      "/repository",
    );
    expect(messages(report.findings)).toEqual([
      "[dependency-advisory] bun audit could not run: spawn failed. Repair: run bun audit in the repository root to see the error (offline: check the connection to the npm registry), then run bun run doctor again.",
    ]);
  });
});

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

type Edge = { readonly label: string; readonly children: readonly Edge[] };

function render(top: string, children: readonly Edge[]): string {
  const lines = [top];
  const walk = (edges: readonly Edge[], prefix: string) => {
    edges.forEach((edge, index) => {
      const last = index === edges.length - 1;
      lines.push(`${prefix}${last ? "└─ " : "├─ "}${edge.label}`);
      walk(edge.children, `${prefix}${last ? "   " : "│  "}`);
    });
  };
  walk(children, "  ");
  return `${lines.join("\n")}\n\n`;
}

describe("generated dependency chains", () => {
  test("name the first package in the chain that the project declares, at any depth", () => {
    const random = seededRandom(20_261_202);
    const kinds = ["", "dev ", "optional "];
    for (let trial = 0; trial < 200; trial += 1) {
      const length = Math.floor(random() * 6);
      const names = Array.from(
        { length: length + 1 },
        (_, index) =>
          `${index % 2 === 0 ? "@scope/" : ""}pkg-${String(trial)}-${String(index)}`,
      );
      let chain: Edge = {
        label: `${kinds[Math.floor(random() * kinds.length)] ?? ""}project (requires 1.0.0)`,
        children: [],
      };
      for (let index = names.length - 1; index >= 1; index -= 1) {
        const decoy: Edge = {
          label: `peer decoy-${String(index)}@1.0.0 (requires ^1.0.0)`,
          children: [{ label: "*deduped", children: [] }],
        };
        chain = {
          label: `${names[index] ?? ""}@1.${String(index)}.0 (requires ^1.0.0)`,
          children: random() < 0.5 ? [decoy, chain] : [chain, decoy],
        };
      }
      const tree = render(`${names[0] ?? ""}@0.0.${String(trial)}`, [chain]);
      const audit = JSON.stringify({
        [names[0] ?? ""]: [
          {
            severity: random() < 0.5 ? "high" : "critical",
            url: "u",
            vulnerable_versions: "*",
          },
        ],
      });
      const [finding] = dependencyAdvisoryFindings(
        readAuditReport({ stdout: audit, stderr: "", exitCode: 1 }),
        { [names[0] ?? ""]: readWhyTrees(tree) },
      );
      expect(finding).toMatchObject(
        length === 0
          ? { directDependency: true, bringsIn: [] }
          : { directDependency: false, bringsIn: [names[length]] },
      );
    }
  });

  test("keep exactly the packages whose worst advisory is high or critical", () => {
    const random = seededRandom(17_19);
    const severities = ["low", "moderate", "high", "critical"] as const;
    for (let trial = 0; trial < 100; trial += 1) {
      const audit: Record<
        string,
        { severity: string; url: string; vulnerable_versions: string }[]
      > = {};
      const expected: string[] = [];
      for (let index = 0; index < 6; index += 1) {
        const name = `pkg-${String(index)}`;
        const picked = Array.from(
          { length: 1 + Math.floor(random() * 3) },
          () => severities[Math.floor(random() * severities.length)] ?? "low",
        );
        audit[name] = picked.map((severity) => ({
          severity,
          url: "u",
          vulnerable_versions: "*",
        }));
        if (picked.includes("high") || picked.includes("critical"))
          expected.push(name);
      }
      const findings = dependencyAdvisoryFindings(
        readAuditReport({
          stdout: JSON.stringify(audit),
          stderr: "",
          exitCode: 1,
        }),
        {},
      );
      expect(
        findings
          .map((finding) =>
            finding.kind === "advisory" ? finding.packageName : "",
          )
          .sort(),
      ).toEqual(expected);
    }
  });
});

describe("the doctor command with the dependency advisory check", () => {
  setDefaultTimeout(30_000);

  test("keeps the turborepo cause and exit code when bun audit cannot reach the registry, and appends one finding", () => {
    const home = testFolder("doctor-advisory-home-");
    try {
      const ran = Bun.spawnSync(
        [
          process.execPath,
          "run",
          join(import.meta.dir, "../src/cli.ts"),
          "doctor",
          "--home",
          home,
          "--json",
        ],
        {
          stdout: "pipe",
          stderr: "pipe",
          timeout: 20_000,
          env: { ...process.env, BUN_CONFIG_REGISTRY: "http://127.0.0.1:9" },
        },
      );
      const body: unknown = JSON.parse(ran.stdout.toString());
      expect(ran.exitCode).toBe(3);
      expect(body).toMatchObject({
        result: { causeCode: "DOMAIN_TURBOREPO_SKILL_MISSING" },
      });
      expect(String(Reflect.get(Object(body), "message"))).toMatch(
        /; \[dependency-advisory\] bun audit could not run: .*ConnectionRefused\. Repair: run bun audit in the repository root to see the error \(offline: check the connection to the npm registry\), then run bun run doctor again\.$/u,
      );
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
