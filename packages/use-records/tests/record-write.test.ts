import { describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  closeSync,
  constants,
  openSync,
  readdirSync,
  rmSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { runInProcess } from "agent-cli-kernel";
import { hostFrom, reportCli } from "../src/index.ts";
import { createRecordFiles } from "../src/record-log.ts";
import { matching } from "./support/report-cli.ts";

setDefaultTimeout(60_000);

const definition = {
  skill: "demo-design",
  ledger: { active: ["decide.tag"], retired: [] },
  taskKinds: ["other"],
  files: ["SKILL.md"],
};

const reportArgs = [
  "report",
  "add",
  "--mode",
  "steer",
  "--task-kind",
  "other",
  "--outcome",
  "clean",
  "--pushback",
  "none",
] as const;

const recordedAt = "2026-12-03T09:33:00.000Z";

const rerun = "Rerun: bun test packages/use-records/tests/record-write.test.ts";

type Files = ReturnType<typeof createRecordFiles>;

function isRecordFile(path: string): boolean {
  return (
    path.includes(join("demo-design", "records")) && path.endsWith(".json")
  );
}

async function reportAdd(
  stateHome: string,
  id: string,
  files: Files,
): Promise<Record<string, unknown>> {
  const cli = reportCli(definition, {
    ...hostFrom(
      {
        NATHANVALE_SKILLS_STATE_HOME: stateHome,
        NATHANVALE_SKILLS_RECORDING: "on",
      },
      stateHome,
      process.versions.bun,
    ),
    now: () => new Date(recordedAt),
    newId: () => id,
    files,
  });
  const ran = await runInProcess(cli.contract, cli.setup)([...reportArgs]);
  if (ran.kind !== "envelope")
    throw new Error(`Expected an envelope, got ${ran.kind}. ${rerun}`);
  return { message: ran.envelope.message, ...ran.envelope.result };
}

async function inStateHome<T>(
  run: (stateHome: string) => Promise<T>,
): Promise<T> {
  const stateHome = testFolder("record-write-");
  try {
    return await run(stateHome);
  } finally {
    rmSync(stateHome, { recursive: true, force: true });
  }
}

const pendingHandoff = {
  owner: "human",
  inspect: [{ kind: "command", command: "demo-design.report.switch.pending" }],
};

describe("report add reports a record write it cannot confirm, and the case it leaves blocks only that record file", () => {
  test("a read-back that differs is DOMAIN_REPORT_UNCONFIRMED with an uncertain record.write; the same record file then refuses DOMAIN_REPORT_UNRESOLVED and another record file completes", async () => {
    await inStateHome(async (stateHome) => {
      const real = createRecordFiles();
      const differing: Files = {
        ...real,
        readCapped: (path, maxBytes) =>
          isRecordFile(path)
            ? { kind: "text", text: "not the stamped record\n" }
            : real.readCapped(path, maxBytes),
      };
      expect(await reportAdd(stateHome, "same-id", differing)).toMatchObject({
        message: matching(
          /^Could not confirm the record .+same-id\.json\. Repair: /,
        ),
        causeCode: "DOMAIN_REPORT_UNCONFIRMED",
        exitCode: 3,
        outcome: "failed",
        transactionState: "unknown",
        data: null,
        effects: { completed: [], remaining: [], uncertain: ["record.write"] },
        handoff: pendingHandoff,
      });
      expect(await reportAdd(stateHome, "same-id", real)).toMatchObject({
        causeCode: "DOMAIN_REPORT_UNRESOLVED",
        exitCode: 3,
        outcome: "refused",
        transactionState: "unchanged",
        handoff: pendingHandoff,
      });
      expect(await reportAdd(stateHome, "other-id", real)).toMatchObject({
        causeCode: "SUCCESS_COMPLETED",
        exitCode: 0,
        transactionState: "completed",
      });
    });
  });
});

const srcIndex = join(import.meta.dir, "..", "src", "index.ts");
const recordLogModule = join(import.meta.dir, "..", "src", "record-log.ts");
const kernelModule = Bun.resolveSync("agent-cli-kernel", import.meta.dir);

function holdingWriter(stateHome: string, release: string): readonly string[] {
  const script = [
    'import { readFileSync, writeSync } from "node:fs";',
    `import { runInProcess } from ${JSON.stringify(kernelModule)};`,
    `import { hostFrom, reportCli } from ${JSON.stringify(srcIndex)};`,
    `import { createRecordFiles } from ${JSON.stringify(recordLogModule)};`,
    "const real = createRecordFiles();",
    "let holding = true;",
    "const files = { ...real, readCapped: (path, maxBytes) => {",
    '  if (holding && path.endsWith("same-id.json")) {',
    "    holding = false;",
    '    writeSync(1, "holding\\n");',
    `    readFileSync(${JSON.stringify(release)});`,
    "  }",
    "  return real.readCapped(path, maxBytes);",
    "} };",
    `const cli = reportCli(${JSON.stringify(definition)}, {`,
    `  ...hostFrom({ NATHANVALE_SKILLS_STATE_HOME: ${JSON.stringify(stateHome)}, NATHANVALE_SKILLS_RECORDING: "on" }, ${JSON.stringify(stateHome)}, process.versions.bun),`,
    `  now: () => new Date(${JSON.stringify(recordedAt)}),`,
    '  newId: () => "same-id",',
    "  files,",
    "});",
    `const ran = await runInProcess(cli.contract, cli.setup)(${JSON.stringify(reportArgs)});`,
    'writeSync(1, `${ran.kind === "envelope" ? ran.envelope.result.causeCode : ran.kind}\\n`);',
  ].join("\n");
  return [process.execPath, "-e", script];
}

async function untilLine(
  stream: ReadableStream<Uint8Array>,
  line: string,
): Promise<{ readonly seen: () => Promise<string> }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let seen = "";
  while (!seen.includes(`${line}\n`)) {
    const chunk = await reader.read();
    if (chunk.done)
      throw new Error(
        `The holding writer ended before it printed ${line}; it printed ${JSON.stringify(seen)}. ${rerun}`,
      );
    seen += decoder.decode(chunk.value, { stream: true });
  }
  return {
    seen: async () => {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) return seen + decoder.decode();
        seen += decoder.decode(chunk.value, { stream: true });
      }
    },
  };
}

function releaseWriter(release: string): void {
  const descriptor = openSync(
    release,
    constants.O_WRONLY | constants.O_NONBLOCK,
  );
  try {
    writeSync(descriptor, "go\n");
  } finally {
    closeSync(descriptor);
  }
}

describe("report add refuses a record file another run is writing", () => {
  test("while another process holds the record file's lock, report add refuses DOMAIN_REPORT_HELD and writes nothing; the holder then completes with the one record file", async () => {
    await inStateHome(async (stateHome) => {
      const release = join(stateHome, "release.fifo");
      expect(Bun.spawnSync(["mkfifo", release]).exitCode).toBe(0);
      const holder = Bun.spawn([...holdingWriter(stateHome, release)], {
        cwd: stateHome,
        env: { PATH: process.env.PATH ?? "", HOME: stateHome },
        stdout: "pipe",
        stderr: "pipe",
      });
      const watchdog = setTimeout(() => {
        holder.kill("SIGKILL");
      }, 30_000);
      try {
        const output = await untilLine(holder.stdout, "holding");
        const held = await reportAdd(stateHome, "same-id", createRecordFiles());
        releaseWriter(release);
        const [printed, stderr, exitCode] = await Promise.all([
          output.seen(),
          new Response(holder.stderr).text(),
          holder.exited,
        ]);
        expect(held).toMatchObject({
          causeCode: "DOMAIN_REPORT_HELD",
          exitCode: 3,
          outcome: "refused",
          transactionState: "unchanged",
          handoff: pendingHandoff,
        });
        expect(readdirSync(join(stateHome, "demo-design", "records"))).toEqual([
          "2026-12-03T09-33-00-000Z-same-id.json",
        ]);
        expect({ printed, stderr, exitCode }).toEqual({
          printed: "holding\nSUCCESS_COMPLETED\n",
          stderr: "",
          exitCode: 0,
        });
      } finally {
        clearTimeout(watchdog);
        if (holder.exitCode === null) holder.kill("SIGKILL");
      }
    });
  });
});
