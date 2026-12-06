import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import type { EvalCheckRunResult } from "@repo/test-support";
import {
  importEvalCaseModule,
  runEvalChecks,
  testFolder,
  toolEnv,
} from "@repo/test-support";
import { loadEvalCase } from "@repo/use-records";

setDefaultTimeout(60_000);

const repoRoot = resolve(import.meta.dir, "..", "..", "..");
const evalPackRoot = join(repoRoot, "evals", "skill-rules");

type VerificationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

function isRealDirectory(path: string): boolean {
  try {
    const stats = lstatSync(path);
    return !stats.isSymbolicLink() && stats.isDirectory();
  } catch {
    return false;
  }
}

function isRealFile(path: string): boolean {
  try {
    const stats = lstatSync(path);
    return !stats.isSymbolicLink() && stats.isFile();
  } catch {
    return false;
  }
}

function isolatedCheckEnv(homeDir: string): Record<string, string> {
  mkdirSync(homeDir, { recursive: true });
  const env = toolEnv();
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (key.startsWith("GIT_") || key.startsWith("TURBO_")) continue;
    clean[key] = value;
  }
  clean.HOME = homeDir;
  return clean;
}

function tailOf(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= 200 ? trimmed : trimmed.slice(-200);
}

function describeCheckFailure(
  caseLabel: string,
  arm: "reference" | "mutant",
  result: EvalCheckRunResult,
): string {
  switch (result.kind) {
    case "passed":
      return `${caseLabel} [${arm}] check=${result.name} unexpectedly exited 0`;
    case "failed":
      return `${caseLabel} [${arm}] check=${result.name} exited ${String(result.exitCode)} stdout=${JSON.stringify(tailOf(result.stdout))} stderr=${JSON.stringify(tailOf(result.stderr))}`;
    case "signaled":
      return `${caseLabel} [${arm}] check=${result.name} signal=${result.signal} timedOut=${String(result.timedOut)} stdout=${JSON.stringify(tailOf(result.stdout))} stderr=${JSON.stringify(tailOf(result.stderr))}`;
    case "timed-out":
      return `${caseLabel} [${arm}] check=${result.name} timedOut=true stdout=${JSON.stringify(tailOf(result.stdout))} stderr=${JSON.stringify(tailOf(result.stderr))}`;
    case "aborted":
      return `${caseLabel} [${arm}] check=${result.name} aborted`;
    case "spawn-error":
      return `${caseLabel} [${arm}] check=${result.name} spawn-error=${result.code}`;
    case "stream-error":
      return `${caseLabel} [${arm}] check=${result.name} stream-error=${result.stream}:${result.code}`;
    default: {
      const unhandled: never = result;
      throw new Error(`Unhandled check result: ${String(unhandled)}`);
    }
  }
}

function isRealMutantFailure(result: EvalCheckRunResult): boolean {
  return (
    result.kind === "failed" ||
    result.kind === "timed-out" ||
    (result.kind === "signaled" && result.timedOut)
  );
}

function checkUnitStructure(
  unitDir: string,
  caseLabel: string,
  allowSibling: boolean,
): VerificationResult {
  if (!isRealFile(join(unitDir, "case.ts"))) {
    return { ok: false, reason: `Missing case.ts in ${caseLabel}` };
  }
  for (const required of ["starter", "reference", "mutant"] as const) {
    if (!isRealDirectory(join(unitDir, required))) {
      return {
        ok: false,
        reason: `Missing required folder ${required}/ in ${caseLabel}`,
      };
    }
  }
  if (!allowSibling && existsSync(join(unitDir, "sibling"))) {
    return {
      ok: false,
      reason: `Nested sibling/ is forbidden in ${caseLabel}`,
    };
  }
  if (allowSibling && !isRealDirectory(join(unitDir, "sibling"))) {
    return {
      ok: false,
      reason: `Missing required folder sibling/ in ${caseLabel}`,
    };
  }
  return { ok: true };
}

async function verifyCaseUnit(
  packRoot: string,
  unitDir: string,
  caseLabel: string,
  allowSibling: boolean,
): Promise<VerificationResult> {
  const structure = checkUnitStructure(unitDir, caseLabel, allowSibling);
  if (!structure.ok) return structure;

  const loaded = await loadEvalCase({
    packRoot,
    caseDir: unitDir,
    loadModule: importEvalCaseModule,
  });
  if (!loaded.ok) {
    return {
      ok: false,
      reason: `Invalid case.ts in ${caseLabel}: ${loaded.reason}`,
    };
  }

  const [firstCheck, ...restChecks] = loaded.value.checks.map((check) => ({
    name: check.name,
    command: check.command,
    timeoutMs: check.timeoutMs.value,
  }));
  if (firstCheck === undefined) {
    return { ok: false, reason: `No checks in ${caseLabel}` };
  }
  const checks = [firstCheck, ...restChecks] as const;

  const refTemp = testFolder("eval-ref-");
  try {
    const workDir = join(refTemp, "work");
    const homeDir = join(refTemp, "home");
    cpSync(join(unitDir, "reference"), workDir, { recursive: true });
    const refResults = await runEvalChecks({
      checks,
      cwd: workDir,
      env: isolatedCheckEnv(homeDir),
    });
    const failedRef = refResults.find((item) => item.kind !== "passed");
    if (failedRef !== undefined) {
      return {
        ok: false,
        reason: describeCheckFailure(caseLabel, "reference", failedRef),
      };
    }
  } finally {
    rmSync(refTemp, { recursive: true, force: true });
  }

  const mutTemp = testFolder("eval-mut-");
  try {
    const workDir = join(mutTemp, "work");
    const homeDir = join(mutTemp, "home");
    cpSync(join(unitDir, "mutant"), workDir, { recursive: true });
    const mutResults = await runEvalChecks({
      checks,
      cwd: workDir,
      env: isolatedCheckEnv(homeDir),
    });
    const badError = mutResults.find(
      (item) => item.kind === "spawn-error" || item.kind === "stream-error",
    );
    if (badError !== undefined) {
      return {
        ok: false,
        reason: describeCheckFailure(caseLabel, "mutant", badError),
      };
    }
    if (!mutResults.some(isRealMutantFailure)) {
      return {
        ok: false,
        reason: `${caseLabel} [mutant] passed all checks (mutant not killed)`,
      };
    }
  } finally {
    rmSync(mutTemp, { recursive: true, force: true });
  }

  return { ok: true };
}

async function verifyFullCase(
  packRoot: string,
  caseName: string,
): Promise<VerificationResult> {
  const caseDir = join(packRoot, caseName);
  const mainResult = await verifyCaseUnit(packRoot, caseDir, caseName, true);
  if (!mainResult.ok) return mainResult;
  return verifyCaseUnit(
    packRoot,
    join(caseDir, "sibling"),
    `${caseName}/sibling`,
    false,
  );
}

describe("eval pack reference and mutant verification", () => {
  test("verifies every committed eval case and its sibling passes reference/ and fails mutant/", async () => {
    expect(isRealDirectory(evalPackRoot)).toBe(true);
    const caseFolders = readdirSync(evalPackRoot)
      .filter((name) => !name.startsWith("."))
      .toSorted();
    expect(caseFolders.length).toBeGreaterThanOrEqual(1);

    for (const folder of caseFolders) {
      expect(await verifyFullCase(evalPackRoot, folder)).toEqual({ ok: true });
    }
  });

  test("negative controls: identical mutant, each missing required file/folder, and nested sibling/sibling/ fail", async () => {
    const firstCase = readdirSync(evalPackRoot)
      .filter((name) => !name.startsWith("."))
      .toSorted()[0];
    expect(firstCase).toBeDefined();
    if (firstCase === undefined) return;

    const withTempPack = async (
      mutate: (caseDir: string) => void,
    ): Promise<VerificationResult> => {
      const packCopy = testFolder("eval-neg-pack-");
      const caseDir = join(packCopy, firstCase);
      try {
        cpSync(join(evalPackRoot, firstCase), caseDir, { recursive: true });
        mutate(caseDir);
        return await verifyFullCase(packCopy, firstCase);
      } finally {
        rmSync(packCopy, { recursive: true, force: true });
      }
    };

    const identicalMutant = await withTempPack((caseDir) => {
      rmSync(join(caseDir, "mutant"), { recursive: true, force: true });
      cpSync(join(caseDir, "reference"), join(caseDir, "mutant"), {
        recursive: true,
      });
    });
    expect(identicalMutant.ok).toBe(false);
    if (!identicalMutant.ok) {
      expect(identicalMutant.reason).toContain("mutant not killed");
    }

    const requiredEntries = [
      "case.ts",
      "starter",
      "reference",
      "mutant",
      "sibling",
      "sibling/case.ts",
      "sibling/starter",
      "sibling/reference",
      "sibling/mutant",
    ] as const;
    for (const relPath of requiredEntries) {
      const missing = await withTempPack((caseDir) => {
        rmSync(join(caseDir, relPath), { recursive: true, force: true });
      });
      expect(missing.ok).toBe(false);
    }

    const nestedSibling = await withTempPack((caseDir) => {
      mkdirSync(join(caseDir, "sibling", "sibling"), { recursive: true });
    });
    expect(nestedSibling.ok).toBe(false);
    if (!nestedSibling.ok) {
      expect(nestedSibling.reason).toContain("Nested sibling/");
    }
  });

  test("AC 5 type-check negative control: checks: [] fails tsc beside a valid case.ts that passes", () => {
    const scratch = testFolder("eval-tsc-neg-");
    const tscBin = join(repoRoot, "node_modules", ".bin", "tsc");
    const useRecordsEvalCase = join(
      repoRoot,
      "packages",
      "use-records",
      "src",
      "eval-case.ts",
    );
    const runTsc = (caseSource: string) => {
      const caseFile = join(scratch, "case.ts");
      const tsconfigFile = join(scratch, "tsconfig.json");
      writeFileSync(caseFile, caseSource);
      writeFileSync(
        tsconfigFile,
        JSON.stringify({
          extends: join(repoRoot, "tsconfig.base.json"),
          compilerOptions: {
            noEmit: true,
            skipLibCheck: true,
            typeRoots: [join(repoRoot, "node_modules", "@types")],
            paths: {
              "@repo/use-records": [useRecordsEvalCase],
            },
          },
          include: ["case.ts"],
        }),
      );
      return Bun.spawnSync([tscBin, "--noEmit", "-p", tsconfigFile], {
        cwd: scratch,
        env: toolEnv(),
        stdout: "pipe",
        stderr: "pipe",
      });
    };

    try {
      const valid = runTsc(
        [
          'import type { EvalCase } from "@repo/use-records";',
          "export const evalCase = {",
          '  skill: "bun-design",',
          '  rule: "decide.isolate-env-and-entry",',
          '  prompt: "Fix bunfig.",',
          '  starter: "starter",',
          '  checks: [{ name: "smoke", command: ["bun", "-e", "process.exit(0)"] }],',
          "  turnLimit: 10,",
          "} as const satisfies EvalCase;",
        ].join("\n"),
      );
      expect(valid.exitCode).toBe(0);

      const emptyChecks = runTsc(
        [
          'import type { EvalCase } from "@repo/use-records";',
          "export const evalCase = {",
          '  skill: "bun-design",',
          '  rule: "decide.isolate-env-and-entry",',
          '  prompt: "Fix bunfig.",',
          '  starter: "starter",',
          "  checks: [],",
          "  turnLimit: 10,",
          "} as const satisfies EvalCase;",
        ].join("\n"),
      );
      expect(emptyChecks.exitCode).not.toBe(0);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});
