import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { testFolder } from "@repo/test-support";
import type { DoctorFinding, DoctorStatus } from "../src/doctor/finding.ts";
import { worstStatus } from "../src/doctor/finding.ts";
import { resolveRealPathWithAncestors } from "../src/doctor/paths.ts";
import {
  classifyInstallRoute,
  compareSemver,
  displayPath,
  hasActiveShellHook,
  isDatabaseFresh,
  parseAtuinInfoDbPath,
  parseAtuinVersionOutput,
  parsePinToml,
  parseSearchFiltersOutput,
  parseStrictSemver,
  parseSupportedShell,
  repairForRoute,
} from "../src/doctor/rules.ts";

describe("doctor rules purity", () => {
  test("src/doctor/rules.ts contains no node:fs import or process.cwd() call", () => {
    const rulesSource = readFileSync(
      resolve(import.meta.dir, "..", "src", "doctor", "rules.ts"),
      "utf8",
    );
    expect(rulesSource).not.toMatch(/from\s+["']node:fs(?:\/promises)?["']/);
    expect(rulesSource).not.toContain("process.cwd");
  });
});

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

describe("doctor displayPath and route classification (pure)", () => {
  test("displayPath shortens resolved paths inside home and returns basename outside", () => {
    const home = "/virtual/real-home";
    const insideFile = "/virtual/real-home/.config/mise/config.toml";
    const siblingFile = "/virtual/real-home2/config.toml";

    expect(displayPath(home, insideFile)).toBe("~/.config/mise/config.toml");
    expect(displayPath(home, home)).toBe("~");
    expect(displayPath(home, siblingFile)).toBe("config.toml");
    expect(displayPath(undefined, insideFile)).toBe("config.toml");
  });

  test("classifyInstallRoute applies first-match precedence across all five routes", () => {
    const home = "/virtual/home";
    const installerBinDir = `${home}/.atuin/bin`;
    const miseDataDir = `${home}/.local/share/mise`;
    const homebrewPrefix = "/virtual/brew";
    const installerBin = `${installerBinDir}/atuin`;
    const miseBin = `${miseDataDir}/installs/atuin/18.26.0/atuin`;
    const brewBin = `${homebrewPrefix}/Cellar/atuin/18.26.0/atuin`;
    const otherBin = "/virtual/usr-local/bin/atuin";

    expect(
      classifyInstallRoute(installerBin, {
        installerBinDir,
        miseDataDir,
        miseGlobalConfigFile: undefined,
        homebrewPrefix,
      }),
    ).toBe("installer");
    expect(
      classifyInstallRoute(miseBin, {
        installerBinDir,
        miseDataDir,
        miseGlobalConfigFile: `${home}/.config/mise/config.toml`,
        homebrewPrefix,
      }),
    ).toBe("mise-managed");
    expect(
      classifyInstallRoute(miseBin, {
        installerBinDir,
        miseDataDir,
        miseGlobalConfigFile: undefined,
        homebrewPrefix,
      }),
    ).toBe("mise");
    expect(
      classifyInstallRoute(brewBin, {
        installerBinDir,
        miseDataDir,
        miseGlobalConfigFile: undefined,
        homebrewPrefix,
      }),
    ).toBe("homebrew");
    expect(
      classifyInstallRoute(otherBin, {
        installerBinDir,
        miseDataDir,
        miseGlobalConfigFile: undefined,
        homebrewPrefix,
      }),
    ).toBe("other");

    const managedRepair = repairForRoute({
      route: "mise-managed",
      pin: "18.26.0",
      home,
      miseGlobalConfigFile: `${home}/.config/mise/config.toml`,
    });
    expect(managedRepair).toContain("~/.config/mise/config.toml");
    expect(managedRepair).not.toContain("mise use -g");
  });
});

describe("doctor async path resolution", () => {
  test("resolveRealPathWithAncestors follows symlinks, preserves missing tails, and uses injected cwd", async () => {
    const scratch = testFolder("skills-atuin-t4-paths-");
    try {
      const realHome = join(scratch, "real-home");
      const linkedHome = join(scratch, "linked-home");
      mkdirSync(join(realHome, ".config", "mise"), { recursive: true });
      symlinkSync(realHome, linkedHome);

      const insideFile = join(realHome, ".config", "mise", "config.toml");
      writeFileSync(insideFile, "", "utf8");
      const canonicalRealHome = realpathSync(realHome);

      expect(
        await resolveRealPathWithAncestors(
          "./linked-home/.config/mise/config.toml",
          scratch,
        ),
      ).toBe(join(canonicalRealHome, ".config", "mise", "config.toml"));
      expect(
        await resolveRealPathWithAncestors(
          "./linked-home/.config/mise/missing.toml",
          scratch,
        ),
      ).toBe(join(canonicalRealHome, ".config", "mise", "missing.toml"));
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

describe("doctor shell-hook, filters, and database pure rules", () => {
  test("parseSupportedShell and hasActiveShellHook distinguish active hooks from comments", () => {
    expect(parseSupportedShell("/virtual/bin/zsh")).toBe("zsh");
    expect(parseSupportedShell("/virtual/bin/bash")).toBe("bash");
    expect(parseSupportedShell("/virtual/bin/fish")).toBe("fish");
    expect(parseSupportedShell("/virtual/bin/tcsh")).toBeNull();
    expect(parseSupportedShell("")).toBeNull();
    expect(parseSupportedShell(undefined)).toBeNull();

    expect(hasActiveShellHook('eval "$(atuin init zsh)"\n')).toBe(true);
    expect(hasActiveShellHook('  eval "$(atuin init bash)"\n')).toBe(true);
    expect(hasActiveShellHook('  # eval "$(atuin init zsh)"\n')).toBe(false);
    expect(hasActiveShellHook("# atuin init fish | source\n")).toBe(false);
    expect(hasActiveShellHook("export FOO=1\n")).toBe(false);
  });

  test("parseSearchFiltersOutput handles array, unquoted bracket, and line formats while rejecting garbage", () => {
    expect(
      parseSearchFiltersOutput(
        '["global", "host", "session", "directory", "workspace"]\n',
      ),
    ).toEqual(["global", "host", "session", "directory", "workspace"]);
    expect(
      parseSearchFiltersOutput("[global, host, session, directory]\n"),
    ).toEqual(["global", "host", "session", "directory"]);
    expect(
      parseSearchFiltersOutput("global\nhost\nsession\ndirectory\nworkspace\n"),
    ).toEqual(["global", "host", "session", "directory", "workspace"]);
    expect(parseSearchFiltersOutput("not valid output\n")).toBeNull();
    expect(parseSearchFiltersOutput("")).toBeNull();
    expect(
      parseSearchFiltersOutput('["global"]\nextra = "garbage"\n'),
    ).toBeNull();
    expect(
      parseSearchFiltersOutput('["not a valid scope", "???"]\n'),
    ).toBeNull();
    expect(parseSearchFiltersOutput('["global", 123]\n')).toBeNull();
    expect(parseSearchFiltersOutput("[not-a-valid-scope]\n")).toBeNull();
  });

  test("parseAtuinInfoDbPath and isDatabaseFresh parse bare/quoted paths and enforce 24h boundary", () => {
    expect(parseAtuinInfoDbPath("client db path: /virtual/history.db\n")).toBe(
      "/virtual/history.db",
    );
    expect(
      parseAtuinInfoDbPath('  client db path: "/virtual/my history.db"\n'),
    ).toBe("/virtual/my history.db");
    expect(parseAtuinInfoDbPath("client db path: \n")).toBeNull();
    expect(parseAtuinInfoDbPath("no db path here\n")).toBeNull();

    const nowMs = 1_700_000_000_000;
    const DAY_MS = 24 * 60 * 60 * 1_000;
    expect(isDatabaseFresh({ nowMs, newestMtimeMs: nowMs - DAY_MS })).toBe(
      true,
    );
    expect(isDatabaseFresh({ nowMs, newestMtimeMs: nowMs - DAY_MS - 1 })).toBe(
      false,
    );
  });
});
