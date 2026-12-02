import type { EvalTask } from "./task.ts";

export type RemoteTarget = {
  readonly repo: string;
  readonly commit: string;
  readonly model: string;
};

export type RemoteCheck = {
  readonly index: number;
  readonly exitCode: number;
  readonly outputTail: string;
};

export type RemoteOutcome = {
  readonly fatal: string | null;
  readonly applies: boolean | null;
  readonly setupExitCode: number | null;
  readonly setupTail: string;
  readonly claudeExitCode: number | null;
  readonly claudeStdout: string | null;
  readonly agentSeconds: number | null;
  readonly checks: readonly RemoteCheck[];
  readonly removed: string | null;
};

const fullSha = /^[0-9a-f]{40}$/;

function encode(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

function decode(text: string): string {
  return Buffer.from(text, "base64").toString("utf8");
}

function decoded(text: string): string {
  return `"$(printf %s '${encode(text)}' | base64 --decode)"`;
}

function quoted(text: string): string {
  return `'${text.replaceAll("'", `'"'"'`)}'`;
}

const preamble = [
  "set -u",
  'export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"',
  'tail64() { tail -n 30 "$1" | base64 | tr -d "\\n"; }',
  'fatal() { echo "@@fatal $(printf %s "$1" | base64 | tr -d "\\n")"; exit 0; }',
  'T=$(mktemp -d) || fatal "mktemp failed"',
  'case "$T" in /var/folders/*|/private/var/folders/*|/tmp/*|/private/tmp/*) ;; *) echo "@@fatal $(printf %s "refusing non-temp folder $T" | base64)"; exit 0;; esac',
  'cleanup() { cd / && rm -rf "$T" && echo "@@removed $T"; }',
  "trap cleanup EXIT",
  'export EVAL_WORK="$T/work"',
  'mkdir -p "$EVAL_WORK"',
  'R="$T/repo"',
];

function cloneSteps(target: RemoteTarget): string[] {
  return [
    `git clone -q ${quoted(target.repo)} "$R" > "$T/clone.log" 2>&1 || fatal "git clone failed: $(tail -n 5 "$T/clone.log")"`,
    'git -C "$R" remote set-url --push origin DISABLED || fatal "could not disable push"',
    `git -C "$R" fetch -q origin ${target.commit} || fatal "git fetch of ${target.commit} failed"`,
    `git -C "$R" switch -q --detach ${target.commit} || fatal "git switch to ${target.commit} failed"`,
    'if git -C "$R" show-ref -q --verify refs/heads/main; then git -C "$R" branch -m main eval-upstream-main || fatal "could not move the clone main aside"; fi',
    'git -C "$R" switch -q -c main || fatal "could not create main at the commit"',
    'git -C "$R" config user.name agent-evals',
    'git -C "$R" config user.email agent-evals@example.invalid',
    'cd "$R" || fatal "cd into clone failed"',
  ];
}

const bunSteps = [
  `BUN_VERSION=$(cd "$T" && bun -e 'const p = await Bun.file(process.argv[1] + "/package.json").json(); process.stdout.write(String(p.devEngines?.packageManager?.version ?? String(p.packageManager ?? "").replace(/^bun@/, "")))' "$R")`,
  '[ -n "$BUN_VERSION" ] || fatal "package.json names no bun version"',
  'BUN_DIR="$HOME/.local/share/mise/installs/bun/$BUN_VERSION/bin"',
  '[ -x "$BUN_DIR/bun" ] || mise install -q "bun@$BUN_VERSION" > /dev/null 2>&1',
  '[ -x "$BUN_DIR/bun" ] || fatal "bun $BUN_VERSION is not installed and mise could not install it"',
  'export PATH="$BUN_DIR:$PATH"',
  'bun install --frozen-lockfile > "$T/install.log" 2>&1 || fatal "bun install failed: $(tail -n 5 "$T/install.log")"',
];

function appliesSteps(task: EvalTask): string[] {
  if (task.appliesWhen === null) return ['echo "@@applies 1"'];
  return [
    `if bash -c ${decoded(task.appliesWhen)} > /dev/null 2>&1; then echo "@@applies 1"; else echo "@@applies 0"; exit 0; fi`,
  ];
}

function setupSteps(task: EvalTask): string[] {
  return [
    ': > "$T/setup.log"',
    ...task.setup.map(
      (line) =>
        `bash -c ${decoded(line)} >> "$T/setup.log" 2>&1 || { code=$?; echo "@@setup $code $(tail64 "$T/setup.log")"; exit 0; }`,
    ),
    'echo "@@setup 0 $(tail64 "$T/setup.log")"',
  ];
}

function agentSteps(task: EvalTask, target: RemoteTarget): string[] {
  return [
    `PROMPT=${decoded(task.prompt)}`,
    "START=$(date +%s)",
    `timeout 1800 claude -p "$PROMPT" --model ${quoted(target.model)} --output-format json --max-turns ${task.maxTurns} --setting-sources project,local --dangerously-skip-permissions --disallowedTools "Bash(git push:*)" "Bash(gh:*)" < /dev/null > "$T/claude.json" 2> "$T/claude.err"`,
    "CLAUDE_EXIT=$?",
    'echo "@@agentSeconds $(( $(date +%s) - START ))"',
    'echo "@@claude $CLAUDE_EXIT $(base64 < "$T/claude.json" | tr -d "\\n")"',
  ];
}

function checkSteps(task: EvalTask): string[] {
  return task.checks.map(
    (check, index) =>
      `timeout 900 bash -c ${decoded(check)} > "$T/check.log" 2>&1; echo "@@check ${index} $? $(tail64 "$T/check.log")"`,
  );
}

export function remoteScript(task: EvalTask, target: RemoteTarget): string {
  if (!fullSha.test(target.commit))
    throw new Error(
      `Commit ${JSON.stringify(target.commit)} is not a full 40-character sha. Repair: resolve the ref to a full sha before building the script.`,
    );
  return [
    ...preamble,
    ...cloneSteps(target),
    ...bunSteps,
    ...appliesSteps(task),
    ...setupSteps(task),
    ...agentSteps(task, target),
    ...checkSteps(task),
    "",
  ].join("\n");
}

function fields(line: string): string[] {
  return line.split(" ").filter((part) => part !== "");
}

function integer(text: string | undefined): number | null {
  if (text === undefined || !/^-?\d+$/.test(text)) return null;
  return Number(text);
}

type MutableOutcome = {
  -readonly [Key in Exclude<keyof RemoteOutcome, "checks">]: RemoteOutcome[Key];
} & { readonly checks: RemoteCheck[] };

function emptyOutcome(): MutableOutcome {
  return {
    fatal: null,
    applies: null,
    setupExitCode: null,
    setupTail: "",
    claudeExitCode: null,
    claudeStdout: null,
    agentSeconds: null,
    checks: [],
    removed: null,
  };
}

function applyLine(outcome: MutableOutcome, line: string): void {
  const [tag, first, second, third] = fields(line);
  if (tag === "@@fatal") outcome.fatal = decode(first ?? "");
  if (tag === "@@applies") outcome.applies = first === "1";
  if (tag === "@@setup") {
    outcome.setupExitCode = integer(first);
    outcome.setupTail = decode(second ?? "");
  }
  if (tag === "@@claude") {
    outcome.claudeExitCode = integer(first);
    outcome.claudeStdout = decode(second ?? "");
  }
  if (tag === "@@agentSeconds") outcome.agentSeconds = integer(first);
  if (tag === "@@check")
    outcome.checks.push({
      index: integer(first) ?? -1,
      exitCode: integer(second) ?? -1,
      outputTail: decode(third ?? ""),
    });
  if (tag === "@@removed") outcome.removed = line.slice("@@removed ".length);
}

export function parseRemoteOutput(stdout: string): RemoteOutcome {
  const outcome = emptyOutcome();
  for (const line of stdout.split("\n")) applyLine(outcome, line.trimEnd());
  return outcome;
}
