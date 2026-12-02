import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const usage =
  "Usage: bun run prune <@repo/package> [turbo prune options, such as --out-dir=<dir>]\n";

function entriesOf(value: unknown): [string, unknown][] {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.entries(value)
    : [];
}

function packageGraphConfig(root: string, folder: string): string {
  const parsed: unknown = JSON.parse(
    readFileSync(join(root, "turbo.json"), "utf8"),
  );
  const config = new Map(entriesOf(parsed));
  const flags = new Map(entriesOf(config.get("futureFlags")));
  flags.set("affectedUsingTaskInputs", false);
  config.set("futureFlags", Object.fromEntries(flags));
  const variant = join(folder, "turbo.package-graph.json");
  writeFileSync(variant, JSON.stringify(Object.fromEntries(config)));
  return variant;
}

async function main(args: readonly string[], root: string): Promise<number> {
  const [target, ...options] = args;
  if (target === undefined || target.startsWith("-")) {
    process.stderr.write(usage);
    return 2;
  }
  const folder = mkdtempSync(join(tmpdir(), "prune-config-"));
  try {
    const child = Bun.spawn(
      [
        join(import.meta.dir, "..", "node_modules", ".bin", "turbo"),
        "prune",
        target,
        "--production",
        `--root-turbo-json=${packageGraphConfig(root, folder)}`,
        ...options,
      ],
      { cwd: root, stdio: ["inherit", "inherit", "inherit"] },
    );
    return await child.exited;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.main)
  process.exitCode = await main(process.argv.slice(2), process.cwd());
