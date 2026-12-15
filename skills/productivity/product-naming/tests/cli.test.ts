import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { createFakePorts, runCli } from "./support/fake-ports.ts";
import type { FetchCall } from "./support/fake-ports.ts";

setDefaultTimeout(30_000);

describe("product-naming screen command", () => {
  test("sorts survivors, triage, needsRecheck, and cut, cancels RDAP GET bodies, and short-circuits before similar-name fan-out", async () => {
    const fetchLog: FetchCall[] = [];
    const cancelledUrls: string[] = [];
    const ports = createFakePorts({
      pathBins: new Set(["pathclash"]),
      brewFormulas: [{ name: "brewclash", aliases: ["brewalias"] }],
      takenUrls: new Set([
        "https://registry.npmjs.org/roll-pin",
        "https://api.github.com/users/takenuser",
        "https://pypi.org/pypi/pypionly/json",
        "https://rdap.verisign.com/com/v1/domain/stempost.com",
      ]),
      rateLimitedUrls: new Set(["https://api.github.com/users/throttled"]),
      githubReposByName: {
        flypress: [
          {
            name: "Flypress",
            full_name: "someone/Flypress",
            stargazers_count: 0,
            language: "TypeScript",
            pushed_at: "2026-07-16T15:51:16Z",
            archived: false,
            description: "Active TS project",
          },
        ],
        archivedbox: [
          {
            name: "archivedbox",
            full_name: "old/archivedbox",
            stargazers_count: 12,
            language: "Go",
            pushed_at: "2025-01-01T00:00:00Z",
            archived: true,
            description: "Archived repo",
          },
        ],
      },
      files: {
        "candidates.json": JSON.stringify({
          maritime: ["stempost"],
          joinery: [
            "rollpin",
            "flypress",
            "pathclash",
            "brewclash",
            "takenuser",
          ],
          soft: ["archivedbox", "pypionly"],
          retry: ["throttled"],
        }),
      },
      fetchLog,
      cancelledUrls,
    });

    const result = await runCli(ports, [
      "screen",
      "--input",
      "candidates.json",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.causeCode).toBe("SUCCESS_UNCHANGED");
    expect(result.data).toMatchObject({
      githubAuth: "authenticated",
      brewIndexLoaded: true,
      survivors: [
        {
          name: "stempost",
          outcome: "survivor",
          rdapDomains: [
            { domain: "stempost.dev", tld: "dev", status: "free" },
            { domain: "stempost.app", tld: "app", status: "free" },
            { domain: "stempost.sh", tld: "sh", status: "free" },
            { domain: "stempost.io", tld: "io", status: "free" },
            { domain: "stempost.com", tld: "com", status: "taken" },
          ],
        },
      ],
      triage: [
        {
          name: "archivedbox",
          outcome: "triage",
          triageReasons: ["github-inactive-repo"],
        },
        {
          name: "pypionly",
          outcome: "triage",
          triageReasons: ["secondary-pypi"],
        },
      ],
      needsRecheck: [{ name: "throttled", outcome: "needs-recheck" }],
      cut: [
        { name: "rollpin", cutReasons: ["npm-similar-name"] },
        { name: "flypress", cutReasons: ["github-exact-repo"] },
        { name: "pathclash", cutReasons: ["path-collision"] },
        { name: "brewclash", cutReasons: ["homebrew-collision"] },
        { name: "takenuser", cutReasons: ["github-account"] },
      ],
    });

    const rdapCalls = fetchLog.filter((call) => call.url.includes("/rdap/"));
    expect(rdapCalls.length).toBeGreaterThan(0);
    expect(rdapCalls.every((call) => call.method === "GET")).toBe(true);
    expect(cancelledUrls.filter((url) => url.includes("/rdap/")).length).toBe(
      rdapCalls.length,
    );

    const takenUserSimilarCalls = fetchLog.filter((call) =>
      call.url.includes("registry.npmjs.org/taken"),
    );
    expect(takenUserSimilarCalls.length).toBe(1);
  });

  test("refuses large unauthenticated batches unless --allow-unauthenticated is set", async () => {
    const thirtyOne = Array.from(
      { length: 31 },
      (_, idx) => `cand${String(idx).padStart(2, "0")}`,
    );
    const ports = createFakePorts({
      githubAuth: { status: "unauthenticated" },
      stdinText: JSON.stringify(thirtyOne),
    });

    const refused = await runCli(ports, [
      "screen",
      "--input",
      "-",
      "--skip-brew",
      "--skip-github-repos",
      "--skip-rdap",
    ]);
    expect(refused.causeCode).toBe(
      "DOMAIN_PRODUCT_NAMING_GITHUB_UNAUTHENTICATED",
    );
    expect(refused.exitCode).toBe(3);

    const allowed = await runCli(ports, [
      "screen",
      "--input",
      "-",
      "--allow-unauthenticated",
      "--skip-brew",
      "--skip-github-repos",
      "--skip-rdap",
    ]);
    expect(allowed.causeCode).toBe("SUCCESS_UNCHANGED");
    expect(allowed.exitCode).toBe(0);
    expect(allowed.data).toMatchObject({
      githubAuth: "unauthenticated",
      totalCandidates: 31,
    });
  });

  test("resumes needsRecheck candidates from a prior screen --json envelope via stdin", async () => {
    const priorEnvelope = JSON.stringify({
      result: {
        data: {
          needsRecheck: [
            {
              name: "stempost",
              territory: "maritime",
              outcome: "needs-recheck",
            },
          ],
        },
      },
    });
    const ports = createFakePorts({ stdinText: priorEnvelope });
    const resumed = await runCli(ports, [
      "screen",
      "--input",
      "-",
      "--retry-recheck",
      "--skip-brew",
      "--skip-github-repos",
      "--skip-rdap",
    ]);
    expect(resumed.exitCode).toBe(0);
    expect(resumed.data).toMatchObject({
      totalCandidates: 1,
      survivors: [{ name: "stempost", territory: "maritime" }],
    });
  });

  test("routes candidates to needsRecheck when npm similar-name probes are rate-limited", async () => {
    const ports = createFakePorts({
      rateLimitedUrls: new Set(["https://registry.npmjs.org/roll-pin"]),
    });
    const result = await runCli(ports, [
      "screen",
      "--name",
      "rollpin",
      "--primary",
      "npm",
      "--skip-brew",
      "--skip-github-repos",
      "--skip-rdap",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.data).toMatchObject({
      survivors: [],
      needsRecheck: [
        {
          name: "rollpin",
          outcome: "needs-recheck",
          similarNameStatus: "rate-limited",
        },
      ],
      cut: [],
    });

    const mixedPorts = createFakePorts({
      takenUrls: new Set(["https://registry.npmjs.org/roll-pin"]),
      rateLimitedUrls: new Set(["https://registry.npmjs.org/roll_pin"]),
    });
    const mixed = await runCli(mixedPorts, [
      "screen",
      "--name",
      "rollpin",
      "--primary",
      "npm",
      "--skip-brew",
      "--skip-github-repos",
      "--skip-rdap",
    ]);
    expect(mixed.exitCode).toBe(0);
    expect(mixed.data).toMatchObject({
      survivors: [],
      needsRecheck: [],
      cut: [
        {
          name: "rollpin",
          outcome: "cut",
          cutReasons: ["npm-similar-name"],
          similarNameHits: ["roll-pin"],
        },
      ],
    });
  });

  test("refuses missing candidates, unreadable input, and invalid JSON input", async () => {
    const ports = createFakePorts({
      files: { "bad.json": "{not-valid" },
    });

    const noCandidates = await runCli(ports, ["screen"]);
    expect(noCandidates.causeCode).toBe("DOMAIN_PRODUCT_NAMING_NO_CANDIDATES");
    expect(noCandidates.exitCode).toBe(3);

    const unreadable = await runCli(ports, [
      "screen",
      "--input",
      "missing.json",
    ]);
    expect(unreadable.causeCode).toBe("DOMAIN_PRODUCT_NAMING_INPUT_UNREADABLE");
    expect(unreadable.exitCode).toBe(3);

    const invalid = await runCli(ports, ["screen", "--input", "bad.json"]);
    expect(invalid.causeCode).toBe("DOMAIN_PRODUCT_NAMING_INPUT_INVALID");
    expect(invalid.exitCode).toBe(3);
  });
});
