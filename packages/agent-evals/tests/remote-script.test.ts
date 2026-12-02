import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testFolder } from "@repo/test-support";
import { parseRemoteOutput, remoteScript } from "../src/remote-script.ts";
import { twoCheckTask } from "./support/outcomes.ts";

const target = {
  repo: "https://github.com/nathanvale/skills",
  commit: "ad9d3df70df4f7cfd31a4c2660c0a85db9e5f5ca",
  model: "claude-sonnet-5-5",
};

function bash(script: string): string {
  const child = Bun.spawnSync(["bash", "-c", script], {
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(child.stderr.toString()).toBe("");
  return child.stdout.toString();
}

test("the script disables push, blocks git push and gh, ignores user-level settings and memory, and runs the named model with the task's max turns", () => {
  const script = remoteScript({ ...twoCheckTask, maxTurns: 7 }, target);
  expect(script).toContain('git -C "$R" remote set-url --push origin DISABLED');
  expect(script).toContain('--disallowedTools "Bash(git push:*)" "Bash(gh:*)"');
  expect(script).toContain("--model 'claude-sonnet-5-5'");
  expect(script).toContain("--max-turns 7 ");
  expect(script).toContain("--setting-sources project,local ");
  expect(script).toContain(
    'git -C "$R" fetch -q origin ad9d3df70df4f7cfd31a4c2660c0a85db9e5f5ca',
  );
  expect(script).toContain("trap cleanup EXIT");
});

test("a prompt with quotes, dollars, backticks and newlines reaches the agent unchanged", () => {
  const prompt = `Say "hi" and 'bye'.\nCost: $HOME \`whoami\` $(date) \\n end`;
  const script = remoteScript({ ...twoCheckTask, prompt }, target);
  const promptLine = script
    .split("\n")
    .find((line) => line.startsWith("PROMPT="));
  expect(promptLine).toBeDefined();
  expect(bash(`${promptLine ?? ""}\nprintf %s "$PROMPT"`)).toBe(prompt);
});

test("a short sha is refused before any script is built", () => {
  expect(() =>
    remoteScript(twoCheckTask, { ...target, commit: "ad9d3df" }),
  ).toThrow("is not a full 40-character sha");
});

test("remote marker lines decode into setup, agent, check and removal fields", () => {
  const stdout = bash(
    [
      'echo "noise from the remote shell"',
      'echo "@@applies 1"',
      'echo "@@setup 0 $(printf %s "setup ok" | base64)"',
      'echo "@@agentSeconds 42"',
      'echo "@@claude 0 $(printf %s "{\\"type\\":\\"result\\"}" | base64)"',
      'echo "@@check 0 0 $(printf %s "" | base64)"',
      'echo "@@check 1 3 $(printf %s "boom: missing b.txt" | base64)"',
      'echo "@@removed remote-temp/tmp.abc123"',
    ].join("\n"),
  );
  expect(parseRemoteOutput(stdout)).toEqual({
    fatal: null,
    applies: true,
    setupExitCode: 0,
    setupTail: "setup ok",
    claudeExitCode: 0,
    claudeStdout: '{"type":"result"}',
    agentSeconds: 42,
    checks: [
      { index: 0, exitCode: 0, outputTail: "" },
      { index: 1, exitCode: 3, outputTail: "boom: missing b.txt" },
    ],
    removed: "remote-temp/tmp.abc123",
  });
});

test("a fatal marker and an inapplicable task decode as such", () => {
  const stdout = bash(
    [
      'echo "@@applies 0"',
      'echo "@@fatal $(printf %s "git clone failed" | base64)"',
    ].join("\n"),
  );
  const parsed = parseRemoteOutput(stdout);
  expect({ fatal: parsed.fatal, applies: parsed.applies }).toEqual({
    fatal: "git clone failed",
    applies: false,
  });
});

test("the Bun version is read even when the clone's bunfig.toml is one the host Bun cannot parse", () => {
  const temp = testFolder("bun-version-");
  const clone = join(temp, "repo");
  mkdirSync(clone);
  writeFileSync(
    join(clone, "bunfig.toml"),
    '[install]\nminimumReleaseAge = "not-a-number"\n',
  );
  writeFileSync(
    join(clone, "package.json"),
    JSON.stringify({
      devEngines: { packageManager: { name: "bun", version: "9.8.7" } },
    }),
  );
  const versionLine = remoteScript(twoCheckTask, target)
    .split("\n")
    .find((line) => line.startsWith("BUN_VERSION="));
  expect(versionLine).toBeDefined();
  const child = Bun.spawnSync(
    ["bash", "-c", `${versionLine ?? ""}\nprintf %s "$BUN_VERSION"`],
    {
      cwd: clone,
      env: { ...process.env, T: temp, R: clone },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(child.stdout.toString()).toBe("9.8.7");
});
