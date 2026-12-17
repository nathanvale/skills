import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { createFakePorts, runCli } from "./support/fake-ports.ts";

setDefaultTimeout(30_000);

const MAIN_ENTRY = join(import.meta.dirname, "..", "src", "main.ts");

describe("product-naming doctor, variants, and process invocation", () => {
  test("reports preflight findings and worst status through doctor", async () => {
    const readyPorts = createFakePorts({
      pathBins: new Set(["git", "bun", "rg"]),
      executables: new Set(["gh", "man"]),
      githubAuth: { status: "authenticated", token: "tok", source: "gh" },
    });
    const ready = await runCli(readyPorts, ["doctor"]);
    expect(ready.exitCode).toBe(0);
    expect(ready.data).toMatchObject({
      worst: "ok",
      checks: [
        { check: "github-auth", status: "ok", cause: "authenticated-via-gh" },
        { check: "manpage-tool", status: "ok", cause: "man-available" },
        { check: "path-index", status: "ok", cause: "path-binaries-indexed" },
      ],
      githubAuth: "authenticated",
      githubTokenSource: "gh",
      ghAvailable: true,
      manAvailable: true,
      pathBinaryCount: 3,
      unauthenticatedBatchLimit: 30,
      readyForLargeBatch: true,
    });

    const unauthPorts = createFakePorts({
      pathBins: new Set(["git"]),
      executables: new Set(["man"]),
      githubAuth: { status: "unauthenticated" },
    });
    const unauth = await runCli(unauthPorts, ["doctor"]);
    expect(unauth.exitCode).toBe(0);
    expect(unauth.data).toMatchObject({
      worst: "warn",
      checks: [
        {
          check: "github-auth",
          status: "warn",
          cause: "github-unauthenticated",
        },
        { check: "manpage-tool", status: "ok", cause: "man-available" },
        { check: "path-index", status: "ok", cause: "path-binaries-indexed" },
      ],
      githubAuth: "unauthenticated",
      githubTokenSource: "none",
      ghAvailable: false,
      manAvailable: true,
      readyForLargeBatch: false,
    });
  });

  test("computes variants, hygiene flags, phonetic collisions, and visual lookalikes offline", async () => {
    const ports = createFakePorts({});
    const result = await runCli(ports, [
      "variants",
      "--name",
      "rollpin",
      "--name",
      "tailband",
      "--name",
      "knurl",
      "--sibling",
      "rolpin",
      "--sibling",
      "tailwind",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.causeCode).toBe("SUCCESS_UNCHANGED");
    expect(result.data).toMatchObject({
      items: [
        {
          name: "rollpin",
          hygieneFlags: ["double-consonant"],
          phoneticSiblingCollisions: ["rolpin"],
          lookalikeSiblingCollisions: ["rolpin"],
          similarNameVariants: [
            "rol-lpin",
            "rol.lpin",
            "rol_lpin",
            "roll-pin",
            "roll.pin",
            "roll_pin",
          ],
        },
        {
          name: "tailband",
          phoneticSiblingCollisions: [],
          lookalikeSiblingCollisions: ["tailwind"],
        },
        {
          name: "knurl",
          hygieneFlags: ["silent-letter-cluster"],
          lookalikeSiblingCollisions: [],
        },
      ],
    });

    const identicalSibling = await runCli(ports, [
      "variants",
      "--name",
      "rollpin",
      "--sibling",
      "rollpin",
    ]);
    expect(identicalSibling.exitCode).toBe(0);
    expect(identicalSibling.data).toMatchObject({
      items: [
        {
          name: "rollpin",
          phoneticPeerCollisions: [],
          phoneticSiblingCollisions: ["rollpin"],
          lookalikePeerCollisions: [],
          lookalikeSiblingCollisions: ["rollpin"],
        },
      ],
    });

    const empty = await runCli(ports, ["variants"]);
    expect(empty.causeCode).toBe("DOMAIN_PRODUCT_NAMING_NO_CANDIDATES");
    expect(empty.exitCode).toBe(3);
  });

  test("executes cleanly as a real subprocess and ignores stray cwd .env with --no-env-file", () => {
    const folder = testFolder("product-naming-proc");
    const badPath = join(folder, "bad.json");
    writeFileSync(badPath, "{invalid", "utf8");
    writeFileSync(
      join(folder, ".env"),
      "GH_TOKEN=poisoned-from-dotenv\n",
      "utf8",
    );

    const isolatedEnv: Record<string, string | undefined> = {
      ...process.env,
      GH_TOKEN: undefined,
      GITHUB_TOKEN: undefined,
      PATH: "",
    };

    const doctorRun = Bun.spawnSync(
      [process.execPath, "--no-env-file", MAIN_ENTRY, "doctor", "--json"],
      { cwd: folder, env: isolatedEnv, timeout: 15_000 },
    );
    expect(doctorRun.exitedDueToTimeout).toBe(false);
    expect(doctorRun.exitCode).toBe(0);
    expect(doctorRun.stderr.toString()).toBe("");
    const doctorParsed: unknown = JSON.parse(doctorRun.stdout.toString());
    expect(doctorParsed).toMatchObject({
      result: {
        causeCode: "SUCCESS_UNCHANGED",
        data: {
          worst: "warn",
          githubAuth: "unauthenticated",
          githubTokenSource: "none",
        },
      },
    });

    const okRun = Bun.spawnSync(
      [
        process.execPath,
        "--no-env-file",
        MAIN_ENTRY,
        "variants",
        "--name",
        "tailband",
        "--sibling",
        "tailwind",
        "--json",
      ],
      { env: { ...process.env }, timeout: 15_000 },
    );
    expect(okRun.exitedDueToTimeout).toBe(false);
    expect(okRun.exitCode).toBe(0);
    expect(okRun.stderr.toString()).toBe("");
    const parsed: unknown = JSON.parse(okRun.stdout.toString());
    expect(parsed).toMatchObject({
      result: { causeCode: "SUCCESS_UNCHANGED" },
    });

    const badRun = Bun.spawnSync(
      [
        process.execPath,
        "--no-env-file",
        MAIN_ENTRY,
        "screen",
        "--input",
        badPath,
        "--json",
      ],
      { env: { ...process.env }, timeout: 15_000 },
    );
    expect(badRun.exitedDueToTimeout).toBe(false);
    expect(badRun.exitCode).toBe(3);
  });
});
