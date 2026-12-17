import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { createProductNamingCli } from "../src/cli.ts";
import { makeMilliseconds } from "../src/screen/brands.ts";
import { loadHomebrewIndex } from "../src/screen/homebrew.ts";
import { createLiveScreenPorts } from "../src/screen/ports.ts";
import type { FetchLike, HttpResponseLike } from "../src/screen/ports.ts";

setDefaultTimeout(30_000);

const MAIN_ENTRY = join(import.meta.dirname, "..", "src", "main.ts");

function makeResponse(status: number, body: unknown): HttpResponseLike {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve(body),
    cancel: () => Promise.resolve(),
  };
}

describe("Homebrew index loading and live screen ports", () => {
  test("does not report a partial Homebrew index as loaded when casks fail", async () => {
    const fetchLike: FetchLike = (url) => {
      if (url.includes("formula.json")) {
        return Promise.resolve(
          makeResponse(200, [{ name: "brewclash", aliases: [] }]),
        );
      }
      return Promise.resolve(makeResponse(503, {}));
    };

    const index = await loadHomebrewIndex({
      fetchLike,
      userAgent: "test-agent",
      timeoutMs: makeMilliseconds(5_000),
    });

    expect(index.status).not.toBe("loaded");
    expect(index.status).toBe("partial");
    if (index.status === "partial") {
      expect(index.names.has("brewclash")).toBe(true);
    }
  });

  test("filters listPathBinaries to executable non-directory entries", () => {
    const binDir = testFolder("product-naming-path");
    mkdirSync(join(binDir, "subdir"));
    const nonExecPath = join(binDir, "plainfile");
    writeFileSync(nonExecPath, "not executable\n", "utf8");
    chmodSync(nonExecPath, 0o644);
    const execPath = join(binDir, "realtool");
    writeFileSync(execPath, "#!/bin/sh\nexit 0\n", "utf8");
    chmodSync(execPath, 0o755);

    const ports = createLiveScreenPorts();
    const binaries = ports.listPathBinaries({ PATH: binDir });

    expect(binaries.has("realtool")).toBe(true);
    expect(binaries.has("plainfile")).toBe(false);
    expect(binaries.has("subdir")).toBe(false);
  });

  test("skips blank GH_TOKEN and falls back to GITHUB_TOKEN", async () => {
    const ports = createLiveScreenPorts();
    const { boundary } = createProductNamingCli({
      env: {},
      ports,
      repoSearchDelayMs: makeMilliseconds(0),
    }).contract;
    const resolution = await ports.resolveGitHubToken({
      env: {
        GH_TOKEN: "   \t  ",
        GITHUB_TOKEN: "  valid-fallback-token  ",
        PATH: "",
      },
      programs: {
        inspect: () => Promise.reject(new Error("gh should not be called")),
      },
      boundary,
    });

    expect(resolution).toEqual({
      status: "authenticated",
      token: "valid-fallback-token",
      source: "env",
    });
  });

  test("stops reading oversized stdin before EOF and refuses with exit code 3", async () => {
    const proc = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        MAIN_ENTRY,
        "screen",
        "--input",
        "-",
        "--json",
      ],
      {
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
        env: { ...process.env },
      },
    );
    const chunk = Buffer.alloc(64 * 1024, "a");
    for (let index = 0; index < 34; index += 1) {
      await proc.stdin.write(chunk);
    }
    await proc.stdin.flush();

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGKILL");
    }, 2_500);
    try {
      const exitCode = await proc.exited;
      const stdout = await new Response(proc.stdout).text();
      expect(timedOut).toBe(false);
      expect(exitCode).toBe(3);
      const parsed: unknown = JSON.parse(stdout);
      expect(parsed).toMatchObject({
        result: {
          causeCode: "DOMAIN_PRODUCT_NAMING_INPUT_UNREADABLE",
        },
      });
    } finally {
      clearTimeout(timer);
      await proc.stdin.end();
    }

    const normalRun = Bun.spawnSync(
      [
        process.execPath,
        "--no-env-file",
        MAIN_ENTRY,
        "screen",
        "--input",
        "-",
        "--json",
      ],
      {
        stdin: Buffer.from("{bad-json", "utf8"),
        env: { ...process.env },
        timeout: 15_000,
      },
    );
    expect(normalRun.exitedDueToTimeout).toBe(false);
    expect(normalRun.exitCode).toBe(3);
    const normalParsed: unknown = JSON.parse(normalRun.stdout.toString());
    expect(normalParsed).toMatchObject({
      result: {
        causeCode: "DOMAIN_PRODUCT_NAMING_INPUT_INVALID",
      },
    });
  });
});
