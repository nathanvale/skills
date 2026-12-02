import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";

type FailedTask = {
  readonly packageName: string;
  readonly task: string;
  readonly logFile: string;
};

const quietFlags = ["--output-logs=errors-only", "--summarize"];
const summaryLine = /^Summary:\s+(\S+\.json)\s*$/m;
const packageRunnerBin = /[\\/]node_modules[\\/]\.bin[\\/]?$/;

function pathWithoutPackageRunnerBins(path: string): string {
  const entries = path.split(delimiter);
  const firstShellEntry = entries.findIndex(
    (entry) => !packageRunnerBin.test(entry),
  );
  return firstShellEntry === -1
    ? ""
    : entries.slice(firstShellEntry).join(delimiter);
}

function own(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null
    ? new Map(Object.entries(value)).get(key)
    : undefined;
}

function failedTasks(root: string, summaryFile: string): FailedTask[] {
  const tasks = own(JSON.parse(readFileSync(summaryFile, "utf8")), "tasks");
  if (!Array.isArray(tasks)) return [];
  const listed: readonly unknown[] = tasks;
  return listed.flatMap((task) => {
    const exitCode = own(own(task, "execution"), "exitCode");
    const logFile = own(task, "logFile");
    if (typeof exitCode !== "number" || exitCode === 0) return [];
    return [
      {
        packageName: String(own(task, "package")),
        task: String(own(task, "task")),
        logFile: typeof logFile === "string" ? join(root, logFile) : "",
      },
    ];
  });
}

function report(root: string, output: string): string {
  const summaryFile = summaryLine.exec(output)?.[1];
  if (summaryFile === undefined || !existsSync(summaryFile))
    return "turbo-run: Turborepo wrote no run summary, so no failed task can be named. Repair: rerun with the same arguments and read the output above.\n";
  const failed = failedTasks(root, summaryFile);
  if (failed.length === 0)
    return `turbo-run: the run failed, but ${summaryFile} names no task with a nonzero exit code (a task may have been interrupted or never started). Repair: read the output above, then rerun with the same arguments.\n`;
  return failed
    .map(
      ({ packageName, task, logFile }) =>
        `failed: ${packageName} ${task}\n  log: ${logFile}${existsSync(logFile) ? "" : " (missing)"}\n`,
    )
    .join("");
}

async function main(args: readonly string[], root: string): Promise<number> {
  const child = Bun.spawn(
    [
      join(import.meta.dir, "..", "node_modules", ".bin", "turbo"),
      "run",
      ...args,
      ...quietFlags,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        PATH: pathWithoutPackageRunnerBins(process.env.PATH ?? ""),
      },
      stdin: "inherit",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  let output = "";
  const decoder = new TextDecoder();
  for await (const chunk of child.stdout) {
    process.stdout.write(chunk);
    output += decoder.decode(chunk, { stream: true });
  }
  const code = await child.exited;
  if (code !== 0) process.stderr.write(report(root, output));
  return code;
}

if (import.meta.main)
  process.exitCode = await main(process.argv.slice(2), process.cwd());
