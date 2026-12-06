import type { Parsed, RuleId, SkillName } from "./use-record-types.ts";
import { ruleId, skillName } from "./use-record-types.ts";

const turnLimitBrand: unique symbol = Symbol("turnLimit");
const millisecondsBrand: unique symbol = Symbol("milliseconds");

export type TurnLimit = {
  readonly [turnLimitBrand]: true;
  readonly value: number;
};

type Milliseconds = {
  readonly [millisecondsBrand]: true;
  readonly value: number;
};

type EvalCheck = {
  readonly name: string;
  readonly command: readonly [string, ...string[]];
  readonly timeoutMs?: number;
};

export type EvalCase = {
  readonly skill: string;
  readonly rule: `${"decide" | "check" | "row"}.${string}`;
  readonly prompt: string;
  readonly starter: string;
  readonly checks: readonly [EvalCheck, ...EvalCheck[]];
  readonly turnLimit: number;
};

export type LoadedEvalCheck = {
  readonly name: string;
  readonly command: readonly [string, ...string[]];
  readonly timeoutMs: Milliseconds;
};

type LoadedEvalCase = {
  readonly skill: SkillName;
  readonly rule: RuleId;
  readonly prompt: string;
  readonly starter: string;
  readonly checks: readonly [LoadedEvalCheck, ...LoadedEvalCheck[]];
  readonly turnLimit: TurnLimit;
};

const defaultCheckTimeoutMs = 30_000;
const maxTimeoutMs = 2_147_483_647;
const maxTurnLimit = 1_000;
const shellExecutables = new Set([
  "sh",
  "/bin/sh",
  "bash",
  "/bin/bash",
  "zsh",
  "/bin/zsh",
]);

function refused<T>(reason: string): Parsed<T> {
  return { ok: false, reason };
}

export function turnLimit(value: number): Parsed<TurnLimit> {
  return Number.isInteger(value) && value >= 1 && value <= maxTurnLimit
    ? { ok: true, value: { [turnLimitBrand]: true, value } }
    : refused(
        `turnLimit must be an integer between 1 and ${String(maxTurnLimit)}.`,
      );
}

function milliseconds(value: number): Parsed<Milliseconds> {
  return Number.isInteger(value) && value >= 1 && value <= maxTimeoutMs
    ? { ok: true, value: { [millisecondsBrand]: true, value } }
    : refused(
        `timeoutMs must be an integer between 1 and ${String(maxTimeoutMs)}.`,
      );
}

function plainObject(value: unknown): object | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : null;
}

function isSafeFolderName(value: string): boolean {
  if (value.length === 0 || value === "." || value === "..") return false;
  if (value.includes("/") || value.includes("\\")) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

function parseCommand(
  raw: unknown,
  label: string,
): Parsed<readonly [string, ...string[]]> {
  if (!Array.isArray(raw) || raw.length === 0)
    return refused(`${label} must be a non-empty argument list.`);
  const parts: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string")
      return refused(`${label} must contain only strings.`);
    parts.push(item);
  }
  const [executable, ...rest] = parts;
  if (executable === undefined || executable.trim().length === 0)
    return refused(`${label} must start with a non-empty executable name.`);
  if (shellExecutables.has(executable) && rest.includes("-c"))
    return refused(
      `${label} must be an argument list, never a shell -c invocation.`,
    );
  return { ok: true, value: [executable, ...rest] };
}

function parseCheckTimeout(raw: unknown, label: string): Parsed<Milliseconds> {
  if (raw === undefined) return milliseconds(defaultCheckTimeoutMs);
  if (typeof raw !== "number")
    return refused(`${label} must be a positive integer.`);
  const parsed = milliseconds(raw);
  return parsed.ok ? parsed : refused(`${label}: ${parsed.reason}`);
}

function parseCheck(raw: unknown, index: number): Parsed<LoadedEvalCheck> {
  const prefix = `checks[${String(index)}]`;
  const obj = plainObject(raw);
  if (obj === null) return refused(`${prefix} must be an object.`);
  const name: unknown = Reflect.get(obj, "name");
  if (typeof name !== "string" || name.trim().length === 0)
    return refused(`${prefix}.name must be a non-empty string.`);
  const command = parseCommand(
    Reflect.get(obj, "command"),
    `${prefix}.command`,
  );
  if (!command.ok) return command;
  const timeoutMs = parseCheckTimeout(
    Reflect.get(obj, "timeoutMs"),
    `${prefix}.timeoutMs`,
  );
  if (!timeoutMs.ok) return timeoutMs;
  return {
    ok: true,
    value: {
      name: name.trim(),
      command: command.value,
      timeoutMs: timeoutMs.value,
    },
  };
}

function parseChecks(
  raw: unknown,
): Parsed<readonly [LoadedEvalCheck, ...LoadedEvalCheck[]]> {
  if (!Array.isArray(raw) || raw.length === 0)
    return refused("checks must be a non-empty list.");
  const checks: LoadedEvalCheck[] = [];
  for (let index = 0; index < raw.length; index += 1) {
    const parsed = parseCheck(raw[index], index);
    if (!parsed.ok) return parsed;
    checks.push(parsed.value);
  }
  const [first, ...rest] = checks;
  if (first === undefined) return refused("checks must be a non-empty list.");
  return { ok: true, value: [first, ...rest] };
}

export function parseEvalCase(raw: unknown): Parsed<LoadedEvalCase> {
  const obj = plainObject(raw);
  if (obj === null) return refused("EvalCase must be an object.");
  const rawSkill: unknown = Reflect.get(obj, "skill");
  if (typeof rawSkill !== "string")
    return refused("skill must be a skill name string.");
  const skill = skillName(rawSkill);
  if (!skill.ok) return refused(`skill: ${skill.reason}`);
  const rawRule: unknown = Reflect.get(obj, "rule");
  if (typeof rawRule !== "string")
    return refused("rule must be a rule id string.");
  const rule = ruleId(rawRule);
  if (!rule.ok) return refused(`rule: ${rule.reason}`);
  const prompt: unknown = Reflect.get(obj, "prompt");
  if (typeof prompt !== "string" || prompt.trim().length === 0)
    return refused("prompt must be a non-empty string.");
  const starter: unknown = Reflect.get(obj, "starter");
  if (typeof starter !== "string" || !isSafeFolderName(starter))
    return refused("starter must be a plain folder name.");
  const rawTurnLimit: unknown = Reflect.get(obj, "turnLimit");
  if (typeof rawTurnLimit !== "number")
    return refused("turnLimit must be an integer.");
  const parsedTurnLimit = turnLimit(rawTurnLimit);
  if (!parsedTurnLimit.ok) return parsedTurnLimit;
  const checks = parseChecks(Reflect.get(obj, "checks"));
  if (!checks.ok) return checks;
  return {
    ok: true,
    value: {
      skill: skill.value,
      rule: rule.value,
      prompt,
      starter,
      checks: checks.value,
      turnLimit: parsedTurnLimit.value,
    },
  };
}
