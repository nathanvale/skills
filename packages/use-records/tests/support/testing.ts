import { join } from "node:path";

export { writersAtBarrier } from "./barrier.ts";
export { runEvalCheck, runEvalChecks } from "./eval-check-runner.ts";
export {
  baseEnv,
  containing,
  entriesIn,
  envelopeOf,
  anyText,
  folderMode,
  matching,
  recordsIn,
  runCli,
  switchEnv,
} from "./report-cli.ts";
export { testSkillPackage } from "./skill-package.ts";

const recordLogModule = join(
  import.meta.dir,
  "..",
  "..",
  "src",
  "record-log.ts",
);

export function killedWriter(folder: string, name: string): readonly string[] {
  const script = [
    `import { nodeRecordFiles, recordLog } from ${JSON.stringify(recordLogModule)};`,
    "recordLog({",
    `  root: ${JSON.stringify(folder)},`,
    "  format: (text) => text,",
    "  parse: (text) => ({ ok: true, value: text }),",
    "  maxBytes: 1024,",
    '  files: { ...nodeRecordFiles, rename: () => { process.kill(process.pid, "SIGKILL"); } },',
    `}).append('{"format":1}\\n', ${JSON.stringify(name)});`,
  ].join("\n");
  return [process.execPath, "-e", script];
}
