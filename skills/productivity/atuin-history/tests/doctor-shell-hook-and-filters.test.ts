import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { testFolder } from "@repo/test-support";
import {
  extractDoctorData,
  readFakeDoctorInvocations,
  runDoctorInProcess,
  startReleaseServer,
  writeFakeDoctorAtuin,
} from "./support/doctor-harness.ts";

type ShellHookCase = {
  readonly label: string;
  readonly shell: string | undefined;
  readonly useZdotdir?: boolean;
  readonly rcRelPath?: string;
  readonly rcContent?: string;
  readonly fallbackRcRelPath?: string;
  readonly fallbackRcContent?: string;
  readonly expectedStatus: "ok" | "warn";
  readonly expectedCause: string;
  readonly expectedRepairFragment?: string;
};

const SHELL_HOOK_CASES: readonly ShellHookCase[] = [
  {
    label: "zsh-default-active",
    shell: "/bin/zsh",
    rcRelPath: ".zshrc",
    rcContent: 'export PATH="$HOME/bin:$PATH"\neval "$(atuin init zsh)"\n',
    expectedStatus: "ok",
    expectedCause: "shell-hook-ok",
  },
  {
    label: "zsh-default-commented",
    shell: "/bin/zsh",
    rcRelPath: ".zshrc",
    rcContent: '  # eval "$(atuin init zsh)"\n',
    expectedStatus: "warn",
    expectedCause: "shell-hook-missing",
    expectedRepairFragment: "atuin init zsh",
  },
  {
    label: "zsh-default-absent",
    shell: "/bin/zsh",
    expectedStatus: "warn",
    expectedCause: "shell-hook-missing",
    expectedRepairFragment: "~/.zshrc",
  },
  {
    label: "zsh-zdotdir-active",
    shell: "/virtual/bin/zsh",
    useZdotdir: true,
    rcRelPath: ".config/zsh/.zshrc",
    rcContent: '  eval "$(atuin init zsh)"\n',
    expectedStatus: "ok",
    expectedCause: "shell-hook-ok",
  },
  {
    label: "zsh-zdotdir-commented",
    shell: "/virtual/bin/zsh",
    useZdotdir: true,
    rcRelPath: ".config/zsh/.zshrc",
    rcContent: "\t# atuin init zsh\n",
    expectedStatus: "warn",
    expectedCause: "shell-hook-missing",
    expectedRepairFragment: "~/.config/zsh/.zshrc",
  },
  {
    label: "zsh-zdotdir-absent",
    shell: "/virtual/bin/zsh",
    useZdotdir: true,
    fallbackRcRelPath: ".zshrc",
    fallbackRcContent: 'eval "$(atuin init zsh)"\n',
    expectedStatus: "warn",
    expectedCause: "shell-hook-missing",
    expectedRepairFragment: "~/.config/zsh/.zshrc",
  },
  {
    label: "bash-bashrc-active",
    shell: "/bin/bash",
    rcRelPath: ".bashrc",
    rcContent: 'eval "$(atuin init bash)"\n',
    expectedStatus: "ok",
    expectedCause: "shell-hook-ok",
  },
  {
    label: "bash-profile-active",
    shell: "/bin/bash",
    rcRelPath: ".bash_profile",
    rcContent: 'eval "$(atuin init bash)"\n',
    expectedStatus: "ok",
    expectedCause: "shell-hook-ok",
  },
  {
    label: "bash-commented",
    shell: "/bin/bash",
    rcRelPath: ".bashrc",
    rcContent: '   # eval "$(atuin init bash)"\n',
    expectedStatus: "warn",
    expectedCause: "shell-hook-missing",
    expectedRepairFragment: "atuin init bash",
  },
  {
    label: "bash-absent",
    shell: "/bin/bash",
    expectedStatus: "warn",
    expectedCause: "shell-hook-missing",
    expectedRepairFragment: "~/.bashrc",
  },
  {
    label: "fish-active",
    shell: "/virtual/bin/fish",
    rcRelPath: ".config/fish/config.fish",
    rcContent: "atuin init fish | source\n",
    expectedStatus: "ok",
    expectedCause: "shell-hook-ok",
  },
  {
    label: "fish-commented",
    shell: "/virtual/bin/fish",
    rcRelPath: ".config/fish/config.fish",
    rcContent: "  # atuin init fish | source\n",
    expectedStatus: "warn",
    expectedCause: "shell-hook-missing",
    expectedRepairFragment: "atuin init fish",
  },
  {
    label: "fish-absent",
    shell: "/virtual/bin/fish",
    expectedStatus: "warn",
    expectedCause: "shell-hook-missing",
    expectedRepairFragment: "~/.config/fish/config.fish",
  },
  {
    label: "other-tcsh",
    shell: "/bin/tcsh",
    expectedStatus: "warn",
    expectedCause: "shell-unknown",
    expectedRepairFragment: "zsh",
  },
  {
    label: "unset-shell",
    shell: undefined,
    expectedStatus: "warn",
    expectedCause: "shell-unknown",
    expectedRepairFragment: "fish",
  },
];

describe("A8: doctor shell-hook check", () => {
  test.each(SHELL_HOOK_CASES)(
    "shell-hook handles $label -> $expectedStatus ($expectedCause)",
    async (spec) => {
      const server = startReleaseServer(() =>
        Response.json({ tag_name: "v18.26.0" }),
      );
      const scratch = testFolder(`skills-atuin-t5-hook-${spec.label}-`);
      try {
        const home = join(scratch, "user-home");
        mkdirSync(home, { recursive: true });
        if (spec.rcRelPath !== undefined && spec.rcContent !== undefined) {
          const rcPath = join(home, spec.rcRelPath);
          mkdirSync(dirname(rcPath), { recursive: true });
          writeFileSync(rcPath, spec.rcContent, "utf8");
        }
        if (
          spec.fallbackRcRelPath !== undefined &&
          spec.fallbackRcContent !== undefined
        ) {
          const fallbackPath = join(home, spec.fallbackRcRelPath);
          mkdirSync(dirname(fallbackPath), { recursive: true });
          writeFileSync(fallbackPath, spec.fallbackRcContent, "utf8");
        }
        const pinFile = join(scratch, "mise.toml");
        writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

        const env: Record<string, string | undefined> = {
          HOME: home,
          PATH: "",
        };
        if (spec.shell !== undefined) {
          env.SHELL = spec.shell;
        }
        if (spec.useZdotdir === true) {
          env.ZDOTDIR = join(home, ".config", "zsh");
        }

        const run = await runDoctorInProcess({
          env,
          cwd: scratch,
          pinFile,
          latestReleaseUrl: server.url,
        });

        expect(run.exitCode).toBe(0);
        const data = extractDoctorData(run.data);
        const hookCheck = data.checks.find((c) => c.check === "shell-hook");
        expect(hookCheck?.status).toBe(spec.expectedStatus);
        expect(hookCheck?.cause).toBe(spec.expectedCause);
        if (spec.expectedStatus === "ok") {
          expect(hookCheck?.repair).toBeUndefined();
        } else {
          expect(hookCheck?.repair).toBeDefined();
          if (spec.expectedRepairFragment !== undefined) {
            expect(hookCheck?.repair).toContain(spec.expectedRepairFragment);
          }
          expect(hookCheck?.repair).not.toContain(home);
        }
      } finally {
        await server.stop();
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  );

  test("shell-hook caps rc file reads at 256 KiB and warns shell-hook-missing", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-hook-cap-");
    try {
      const home = join(scratch, "user-home");
      mkdirSync(home, { recursive: true });
      const hookLine = '\neval "$(atuin init zsh)"\n';
      const maxBytes = 262_144;
      writeFileSync(
        join(home, ".zshrc"),
        `${"#".repeat(maxBytes - hookLine.length)}${hookLine}`,
        "utf8",
      );
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const exactCapRun = await runDoctorInProcess({
        env: { HOME: home, PATH: "", SHELL: "/bin/zsh" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });
      const exactCapCheck = extractDoctorData(exactCapRun.data).checks.find(
        (c) => c.check === "shell-hook",
      );
      expect(exactCapCheck?.status).toBe("ok");
      expect(exactCapCheck?.cause).toBe("shell-hook-ok");

      writeFileSync(
        join(home, ".zshrc"),
        `${"#".repeat(maxBytes + 1 - hookLine.length)}${hookLine}`,
        "utf8",
      );

      const overCapRun = await runDoctorInProcess({
        env: { HOME: home, PATH: "", SHELL: "/bin/zsh" },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });

      const overCapCheck = extractDoctorData(overCapRun.data).checks.find(
        (c) => c.check === "shell-hook",
      );
      expect(overCapCheck?.status).toBe("warn");
      expect(overCapCheck?.cause).toBe("shell-hook-missing");
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("src/doctor/checks.ts does not import or call uncapped readFile", () => {
    const checksSource = readFileSync(
      resolve(import.meta.dir, "..", "src", "doctor", "checks.ts"),
      "utf8",
    );
    expect(checksSource).not.toMatch(/\breadFile\b/);
    expect(checksSource).toMatch(/\bopen\b/);
  });
});

describe("A12: doctor filters check", () => {
  test.each([
    {
      label: "json-array-all-five",
      stdout: '["global", "host", "session", "directory", "workspace"]\n',
      exitCode: 0,
      expectedStatus: "ok",
      expectedCause: "filters-ok",
    },
    {
      label: "lines-all-five",
      stdout: "global\nhost\nsession\ndirectory\nworkspace\n",
      exitCode: 0,
      expectedStatus: "ok",
      expectedCause: "filters-ok",
    },
    {
      label: "missing-workspace",
      stdout: '["global", "host", "session", "directory"]\n',
      exitCode: 0,
      expectedStatus: "warn",
      expectedCause: "filter-disabled",
      expectedRepairFragment: "workspace",
    },
    {
      label: "unparseable-garbage",
      stdout: "RAW_FILTER_LEAK_TOKEN_7712 garbage output\n",
      exitCode: 0,
      expectedStatus: "warn",
      expectedCause: "filters-unparseable",
    },
    {
      label: "nonzero-exit",
      stdout: "RAW_FILTER_LEAK_TOKEN_7712\n",
      exitCode: 1,
      expectedStatus: "warn",
      expectedCause: "filters-unparseable",
    },
  ] as const)(
    "filters handles $label -> $expectedStatus ($expectedCause)",
    async (spec) => {
      const server = startReleaseServer(() =>
        Response.json({ tag_name: "v18.26.0" }),
      );
      const scratch = testFolder(`skills-atuin-t5-filters-${spec.label}-`);
      try {
        const home = join(scratch, "user-home");
        const binDir = join(scratch, "bin");
        const logFile = join(scratch, "invocations.ndjson");
        writeFakeDoctorAtuin(join(binDir, "atuin"), {
          filters: { stdout: spec.stdout, exitCode: spec.exitCode },
          logFile,
        });
        const pinFile = join(scratch, "mise.toml");
        writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

        const run = await runDoctorInProcess({
          env: { HOME: home, PATH: binDir, SHELL: "/bin/zsh" },
          cwd: scratch,
          pinFile,
          latestReleaseUrl: server.url,
        });

        expect(run.exitCode).toBe(0);
        const filtersCheck = extractDoctorData(run.data).checks.find(
          (c) => c.check === "filters",
        );
        expect(filtersCheck?.status).toBe(spec.expectedStatus);
        expect(filtersCheck?.cause).toBe(spec.expectedCause);
        if (
          "expectedRepairFragment" in spec &&
          spec.expectedRepairFragment !== undefined
        ) {
          expect(filtersCheck?.repair).toContain(spec.expectedRepairFragment);
        }
        expect(run.serialized).not.toContain("RAW_FILTER_LEAK_TOKEN_7712");
        expect(
          readFakeDoctorInvocations(logFile).map((entry) => entry.argv),
        ).toContainEqual(["config", "get", "--resolved", "search.filters"]);
      } finally {
        await server.stop();
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  );

  test("filters is skipped without spawning when installed fails", async () => {
    const server = startReleaseServer(() =>
      Response.json({ tag_name: "v18.26.0" }),
    );
    const scratch = testFolder("skills-atuin-t5-filters-skipped-");
    try {
      const binDir = join(scratch, "bin");
      const logFile = join(scratch, "invocations.ndjson");
      writeFakeDoctorAtuin(join(binDir, "atuin"), {
        version: { stdout: "atuin 18.25.0\n", exitCode: 0 },
        logFile,
      });
      const pinFile = join(scratch, "mise.toml");
      writeFileSync(pinFile, '[tools]\natuin = "18.26.0"\n', "utf8");

      const run = await runDoctorInProcess({
        env: { HOME: join(scratch, "home"), PATH: binDir },
        cwd: scratch,
        pinFile,
        latestReleaseUrl: server.url,
      });

      const filtersCheck = extractDoctorData(run.data).checks.find(
        (c) => c.check === "filters",
      );
      expect(filtersCheck).toEqual({
        check: "filters",
        status: "skipped",
        cause: "installed-failed",
      });
      const invocations = readFakeDoctorInvocations(logFile);
      expect(invocations.map((entry) => entry.argv)).toEqual([["--version"]]);
    } finally {
      await server.stop();
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
