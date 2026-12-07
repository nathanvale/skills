import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import type { DoctorFinding, DoctorStatus } from "../src/doctor/finding.ts";
import { worstStatus } from "../src/doctor/finding.ts";
import {
  classifyInstallRoute,
  compareSemver,
  displayPath,
  parseAtuinVersionOutput,
  parsePinToml,
  parseStrictSemver,
  repairForRoute,
} from "../src/doctor/rules.ts";

describe("doctor worstStatus ranking", () => {
  test("ranks fail > warn > ok > skipped across all pairs", () => {
    const ordered: readonly DoctorStatus[] = ["skipped", "ok", "warn", "fail"];
    const makeFinding = (status: DoctorStatus): DoctorFinding => {
      switch (status) {
        case "ok":
          return { check: "installed", status: "ok", cause: "installed-ok" };
        case "skipped":
          return { check: "pin", status: "skipped", cause: "installed-failed" };
        case "warn":
          return {
            check: "version",
            status: "warn",
            cause: "latest-unknown",
            repair: "Retry later.",
          };
        case "fail":
          return {
            check: "installed",
            status: "fail",
            cause: "atuin-not-found",
            repair: "Install Atuin.",
          };
      }
    };

    for (let left = 0; left < ordered.length; left += 1) {
      for (let right = 0; right < ordered.length; right += 1) {
        const leftStatus = ordered[left];
        const rightStatus = ordered[right];
        const expected = ordered[Math.max(left, right)];
        if (
          leftStatus === undefined ||
          rightStatus === undefined ||
          expected === undefined
        ) {
          throw new Error("Expected ordered statuses");
        }
        expect(
          worstStatus([makeFinding(leftStatus), makeFinding(rightStatus)]),
        ).toBe(expected);
      }
    }
  });
});

describe("doctor semver parsing and numeric comparison", () => {
  test("parses real Atuin --version output including (NO_GIT) suffix", () => {
    expect(parseAtuinVersionOutput("atuin 18.26.0 (NO_GIT)\n")).toEqual({
      major: 18,
      minor: 26,
      patch: 0,
    });
    expect(parseAtuinVersionOutput("atuin 18.25.9\n")).toEqual({
      major: 18,
      minor: 25,
      patch: 9,
    });
    expect(parseAtuinVersionOutput("v18.9.0")).toEqual({
      major: 18,
      minor: 9,
      patch: 0,
    });
    expect(parseAtuinVersionOutput("not-a-version")).toBeNull();
    expect(parseAtuinVersionOutput("")).toBeNull();
  });

  test("compares numeric major.minor.patch rather than strings", () => {
    const v18_9_0 = parseStrictSemver("18.9.0");
    const v18_25_1 = parseStrictSemver("18.25.1");
    const v18_26_0 = parseStrictSemver("v18.26.0");
    expect(v18_9_0).not.toBeNull();
    expect(v18_25_1).not.toBeNull();
    expect(v18_26_0).not.toBeNull();
    if (v18_9_0 === null || v18_25_1 === null || v18_26_0 === null) {
      throw new Error("Expected parsed semvers");
    }
    expect(compareSemver(v18_9_0, v18_25_1)).toBe(-1);
    expect(compareSemver(v18_25_1, v18_9_0)).toBe(1);
    expect(compareSemver(v18_26_0, v18_26_0)).toBe(0);
  });

  test("generated semver triplets satisfy strict total order", () => {
    const versions = [
      "0.0.1",
      "1.0.0",
      "1.2.9",
      "1.2.10",
      "1.10.0",
      "18.9.0",
      "18.25.1",
      "18.25.9",
      "18.26.0",
      "18.26.1",
      "19.0.0",
    ].map((raw) => {
      const parsed = parseStrictSemver(raw);
      if (parsed === null) {
        throw new Error(`Expected valid semver: ${raw}`);
      }
      return parsed;
    });

    for (let i = 0; i < versions.length; i += 1) {
      for (let j = 0; j < versions.length; j += 1) {
        const left = versions[i];
        const right = versions[j];
        if (left === undefined || right === undefined) {
          throw new Error("Expected version pair");
        }
        const expected = i < j ? -1 : i > j ? 1 : 0;
        expect(compareSemver(left, right)).toBe(expected);
      }
    }
  });
});

describe("doctor pin TOML parsing", () => {
  test("accepts valid [tools] atuin string semver", () => {
    expect(parsePinToml('[tools]\natuin = "18.26.0"\n')).toEqual({
      ok: true,
      version: { major: 18, minor: 26, patch: 0 },
      raw: "18.26.0",
    });
    expect(parsePinToml('[tools]\natuin = "v18.26.0"\n')).toEqual({
      ok: true,
      version: { major: 18, minor: 26, patch: 0 },
      raw: "18.26.0",
    });
  });

  test("refuses malformed TOML, table form, missing key, and non-version strings", () => {
    const mustRefuse = [
      "[tools\natuin = 18",
      '[tools.atuin]\nversion = "18.26.0"\n',
      '[tools]\natuin = { version = "18.26.0" }\n',
      '[tools]\natuin = "latest"\n',
      '[tools]\natuin = "18.26"\n',
      '[tools]\natuin = "18.26.0 extra"\n',
      "[tools]\natuin = 18\n",
      "[tools]\n",
      "",
    ] as const;

    for (const content of mustRefuse) {
      expect(parsePinToml(content)).toEqual({ ok: false, kind: "malformed" });
    }
  });
});

describe("doctor displayPath and route classification", () => {
  test("displayPath shortens real paths inside home and returns basename outside", () => {
    const scratch = testFolder("skills-atuin-t4-display-");
    try {
      const realHome = join(scratch, "real-home");
      const linkedHome = join(scratch, "linked-home");
      const siblingHome = join(scratch, "real-home2");
      mkdirSync(join(realHome, ".config", "mise"), { recursive: true });
      mkdirSync(siblingHome, { recursive: true });
      symlinkSync(realHome, linkedHome);

      const insideFile = join(realHome, ".config", "mise", "config.toml");
      writeFileSync(insideFile, "", "utf8");
      const missingInside = join(linkedHome, ".config", "mise", "missing.toml");
      const siblingFile = join(siblingHome, "config.toml");
      writeFileSync(siblingFile, "", "utf8");

      expect(displayPath(linkedHome, insideFile)).toBe(
        "~/.config/mise/config.toml",
      );
      expect(displayPath(realHome, missingInside)).toBe(
        "~/.config/mise/missing.toml",
      );
      expect(displayPath(realHome, siblingFile)).toBe("config.toml");
      expect(displayPath(undefined, insideFile)).toBe("config.toml");
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("classifyInstallRoute applies first-match precedence across all five routes", () => {
    const scratch = testFolder("skills-atuin-t4-route-");
    try {
      const home = join(scratch, "home");
      const installerBin = join(home, ".atuin", "bin", "atuin");
      const miseBin = join(
        home,
        ".local",
        "share",
        "mise",
        "installs",
        "atuin",
        "18.26.0",
        "atuin",
      );
      const customBrew = join(scratch, "brew");
      const brewBin = join(customBrew, "Cellar", "atuin", "18.26.0", "atuin");
      const otherBin = join(scratch, "usr-local", "bin", "atuin");

      expect(classifyInstallRoute(installerBin, { HOME: home })).toBe(
        "installer",
      );
      expect(
        classifyInstallRoute(miseBin, {
          HOME: home,
          MISE_GLOBAL_CONFIG_FILE: join(home, ".config", "mise", "config.toml"),
        }),
      ).toBe("mise-managed");
      expect(classifyInstallRoute(miseBin, { HOME: home })).toBe("mise");
      expect(
        classifyInstallRoute(brewBin, {
          HOME: home,
          HOMEBREW_PREFIX: customBrew,
        }),
      ).toBe("homebrew");
      expect(classifyInstallRoute(otherBin, { HOME: home })).toBe("other");

      const managedRepair = repairForRoute({
        route: "mise-managed",
        pin: "18.26.0",
        home,
        miseGlobalConfigFile: join(home, ".config", "mise", "config.toml"),
      });
      expect(managedRepair).toContain("~/.config/mise/config.toml");
      expect(managedRepair).not.toContain("mise use -g");
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
