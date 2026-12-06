import type { TurnLimit } from "./eval-case.ts";
import { turnLimit } from "./eval-case.ts";
import type { ParsedRecord } from "./use-record.ts";
import type { Instant, Sha } from "./use-record-types.ts";
import { instant, sha } from "./use-record-types.ts";

type EvalArm =
  | { readonly kind: "old"; readonly commit: Sha }
  | { readonly kind: "new"; readonly commit: Sha }
  | { readonly kind: "no-skill" };

export type EvalPins = {
  readonly model: string;
  readonly harness: string;
  readonly turnLimit: TurnLimit;
};

type EvalCheckOutcome = {
  readonly name: string;
  readonly exitCode: number;
};

type EvalResult = {
  readonly format: 1;
  readonly time: Instant;
  readonly arm: EvalArm;
  readonly pins: EvalPins;
  readonly passed: boolean;
  readonly checks: readonly EvalCheckOutcome[];
  readonly costUsd?: number;
};

const maxPinTextLength = 128;

function failField<T>(field: string): ParsedRecord<T> {
  return { ok: false, problem: "unparseable", field };
}

function plainObject(value: unknown): object | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : null;
}

function hasControlChar(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function parsePinText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > maxPinTextLength ||
    hasControlChar(trimmed)
  )
    return null;
  return trimmed;
}

function parseArm(raw: unknown): ParsedRecord<EvalArm> {
  const obj = plainObject(raw);
  if (obj === null) return failField("arm");
  const kind: unknown = Reflect.get(obj, "kind");
  const rawCommit: unknown = Reflect.get(obj, "commit");
  if (kind === "no-skill") {
    return rawCommit === undefined
      ? { ok: true, value: { kind: "no-skill" } }
      : failField("arm.commit");
  }
  if (kind !== "old" && kind !== "new") return failField("arm.kind");
  if (typeof rawCommit !== "string") return failField("arm.commit");
  const commit = sha(rawCommit);
  return commit.ok
    ? { ok: true, value: { kind, commit: commit.value } }
    : failField("arm.commit");
}

function parsePins(raw: unknown): ParsedRecord<EvalPins> {
  const obj = plainObject(raw);
  if (obj === null) return failField("pins");
  const model = parsePinText(Reflect.get(obj, "model"));
  if (model === null) return failField("pins.model");
  const harness = parsePinText(Reflect.get(obj, "harness"));
  if (harness === null) return failField("pins.harness");
  const rawLimit: unknown = Reflect.get(obj, "turnLimit");
  if (typeof rawLimit !== "number") return failField("pins.turnLimit");
  const parsedLimit = turnLimit(rawLimit);
  if (!parsedLimit.ok) return failField("pins.turnLimit");
  return {
    ok: true,
    value: { model, harness, turnLimit: parsedLimit.value },
  };
}

function parseCheckOutcome(raw: unknown): EvalCheckOutcome | null {
  const obj = plainObject(raw);
  if (obj === null) return null;
  const name: unknown = Reflect.get(obj, "name");
  const exitCode: unknown = Reflect.get(obj, "exitCode");
  if (
    typeof name !== "string" ||
    name.trim().length === 0 ||
    typeof exitCode !== "number" ||
    !Number.isInteger(exitCode)
  )
    return null;
  return { name, exitCode };
}

function parseChecks(raw: unknown): ParsedRecord<readonly EvalCheckOutcome[]> {
  if (!Array.isArray(raw)) return failField("checks");
  const outcomes: EvalCheckOutcome[] = [];
  for (const entry of raw) {
    const parsed = parseCheckOutcome(entry);
    if (parsed === null) return failField("checks");
    outcomes.push(parsed);
  }
  return { ok: true, value: outcomes };
}

function parseCostUsd(raw: unknown): ParsedRecord<number | undefined> {
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0)
    return failField("costUsd");
  return { ok: true, value: raw };
}

function parseJsonObject(text: string): object | null {
  try {
    return plainObject(JSON.parse(text));
  } catch {
    return null;
  }
}

export function parseEvalResult(raw: string): ParsedRecord<EvalResult> {
  const source = parseJsonObject(raw);
  if (source === null) return { ok: false, problem: "unparseable" };
  const format: unknown = Reflect.get(source, "format");
  if (format !== 1)
    return typeof format === "number"
      ? { ok: false, problem: "unknown-format" }
      : failField("format");
  const rawTime: unknown = Reflect.get(source, "time");
  if (typeof rawTime !== "string") return failField("time");
  const parsedTime = instant(rawTime);
  if (!parsedTime.ok) return failField("time");
  const arm = parseArm(Reflect.get(source, "arm"));
  if (!arm.ok) return arm;
  const pins = parsePins(Reflect.get(source, "pins"));
  if (!pins.ok) return pins;
  const passed: unknown = Reflect.get(source, "passed");
  if (typeof passed !== "boolean") return failField("passed");
  const checks = parseChecks(Reflect.get(source, "checks"));
  if (!checks.ok) return checks;
  const costUsd = parseCostUsd(Reflect.get(source, "costUsd"));
  if (!costUsd.ok) return costUsd;
  return {
    ok: true,
    value: {
      format: 1,
      time: parsedTime.value,
      arm: arm.value,
      pins: pins.value,
      passed,
      checks: checks.value,
      ...(costUsd.value === undefined ? {} : { costUsd: costUsd.value }),
    },
  };
}
