import { expect, test } from "bun:test";
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { testFolder } from "@repo/test-support";

test("copied hello-world skill runs standalone in a sterile folder without node_modules", () => {
  const isolated = testFolder("portable-hello-world-");
  const unrelatedCwd = testFolder("portable-cwd-");
  try {
    const sourceSkill = join(import.meta.dir, "..");
    const copiedSkill = join(isolated, "hello-world");
    cpSync(sourceSkill, copiedSkill, {
      recursive: true,
      filter: (path) =>
        !relative(sourceSkill, path).split(sep).includes("node_modules"),
    });
    expect(existsSync(join(copiedSkill, "node_modules"))).toBe(false);
    const portableCli = join(copiedSkill, "dist", "cli.mjs");

    const bundleText = readFileSync(portableCli, "utf8");
    expect(bundleText).not.toContain("@logtape");
    expect(bundleText).not.toContain("linux-flock");
    expect(bundleText).not.toContain("addons/diagnostics");

    const discovered = Bun.spawnSync(
      [process.execPath, portableCli, "--discover", "--json"],
      { cwd: unrelatedCwd, stdout: "pipe", stderr: "pipe" },
    );
    expect({
      exitCode: discovered.exitCode,
      stderr: discovered.stderr.toString(),
    }).toEqual({ exitCode: 0, stderr: "" });
    const discoveredBody: unknown = JSON.parse(discovered.stdout.toString());
    expect(discoveredBody).toHaveProperty(
      "availablePaths",
      expect.arrayContaining([
        "hello-world.command-discovery",
        "hello-world.discovery",
        "hello-world.dispatch",
        "hello-world.greet",
        "hello-world.help",
      ]),
    );
    expect(discoveredBody).toMatchObject({
      contractVersion: "3.0.0",
      result: {
        commandIdentity: "hello-world.discovery",
        causeCode: "SUCCESS_UNCHANGED",
      },
    });

    const ok = Bun.spawnSync(
      [process.execPath, portableCli, "greet", "Portable", "--json"],
      { cwd: unrelatedCwd, stdout: "pipe", stderr: "pipe" },
    );
    expect({ exitCode: ok.exitCode, stderr: ok.stderr.toString() }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    expect(JSON.parse(ok.stdout.toString())).toMatchObject({
      result: {
        commandIdentity: "hello-world.greet",
        causeCode: "SUCCESS_UNCHANGED",
        data: { greeting: "Hello, Portable!", name: "Portable", loud: false },
      },
    });

    const blank = Bun.spawnSync(
      [process.execPath, portableCli, "greet", "   ", "--json"],
      { cwd: unrelatedCwd, stdout: "pipe", stderr: "pipe" },
    );
    expect({
      exitCode: blank.exitCode,
      stderr: blank.stderr.toString(),
    }).toEqual({
      exitCode: 3,
      stderr: "",
    });
    expect(JSON.parse(blank.stdout.toString())).toMatchObject({
      result: {
        commandIdentity: "hello-world.greet",
        causeCode: "DOMAIN_HELLO_BLANK_NAME",
      },
    });

    const badFlag = Bun.spawnSync(
      [process.execPath, portableCli, "--unknown-flag"],
      { cwd: unrelatedCwd, stdout: "pipe", stderr: "pipe" },
    );
    expect(badFlag.exitCode).toBe(2);
    expect(badFlag.stdout.toString()).toBe("");
    expect(badFlag.stderr.toString().trim().length).toBeGreaterThan(0);
  } finally {
    rmSync(isolated, { recursive: true, force: true });
    rmSync(unrelatedCwd, { recursive: true, force: true });
  }
});
