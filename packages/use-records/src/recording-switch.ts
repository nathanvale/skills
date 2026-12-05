import { join } from "node:path";
import type { Host } from "./host.ts";
import { errorCode } from "./record-log.ts";
import type { Parsed } from "./use-record.ts";

const calendarDateBrand: unique symbol = Symbol("calendarDate");

export type CalendarDate = {
  readonly [calendarDateBrand]: true;
  readonly value: string;
};

export type SwitchFile =
  | {
      readonly format: 1;
      readonly state: "on";
      readonly until: CalendarDate | null;
    }
  | { readonly format: 1; readonly state: "off" };

type SwitchReason = "variable" | "file" | "missing" | "unreadable" | "expired";

export type SwitchStatus = {
  readonly state: "on" | "off";
  readonly until: string | null;
  readonly reason: SwitchReason;
  readonly ignoredVariable: string | null;
};

type SwitchRead =
  | { readonly kind: "read"; readonly file: SwitchFile }
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable" };

export type SwitchWriteResult =
  | { readonly kind: "written"; readonly path: string }
  | {
      readonly kind: "written-unconfirmed";
      readonly path: string;
      readonly detail: string;
    }
  | { readonly kind: "failed"; readonly detail: string };

const switchFileName = "switch.json";
const switchMaxBytes = 4_096;
const calendarDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;

const melbourneDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Australia/Melbourne",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export const switchRepairs = {
  until:
    "Pass --until as a real YYYY-MM-DD calendar date that is today or later in Australia/Melbourne time, or omit --until.",
  state:
    "Set NATHANVALE_SKILLS_STATE_HOME or XDG_STATE_HOME to an absolute path, or set HOME, then run report switch again.",
  write:
    "Make the state root folder named in the message writable by this user, then run report switch again.",
} as const;

export function calendarDate(text: string): Parsed<CalendarDate> {
  const match = calendarDatePattern.exec(text);
  if (match === null) {
    return { ok: false, reason: `${text} is not a YYYY-MM-DD calendar date.` };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return { ok: false, reason: `${text} is not a real calendar date.` };
  }
  return { ok: true, value: { [calendarDateBrand]: true, value: text } };
}

export function melbourneToday(now: Date): CalendarDate {
  const parsed = calendarDate(melbourneDateFormat.format(now));
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.value;
}

function formatSwitchFile(file: SwitchFile): string {
  if (file.state === "off") {
    return `${JSON.stringify({ format: 1, state: "off" })}\n`;
  }
  return `${JSON.stringify({
    format: 1,
    state: "on",
    until: file.until === null ? null : file.until.value,
  })}\n`;
}

function parseOnUntil(raw: object): Parsed<CalendarDate | null> {
  if (!Object.hasOwn(raw, "until")) {
    return { ok: false, reason: "on switch file must include until." };
  }
  const until: unknown = Reflect.get(raw, "until");
  if (until === null) return { ok: true, value: null };
  if (typeof until !== "string") {
    return { ok: false, reason: "until must be a YYYY-MM-DD string or null." };
  }
  return calendarDate(until);
}

function parseSwitchFile(text: string): Parsed<SwitchFile> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: "switch.json is not valid JSON." };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: "switch.json must be a JSON object." };
  }
  const format: unknown = Reflect.get(raw, "format");
  const state: unknown = Reflect.get(raw, "state");
  if (format !== 1) return { ok: false, reason: "Unsupported switch format." };
  const keys = Object.keys(raw);
  if (state === "off") {
    if (keys.some((key) => key !== "format" && key !== "state")) {
      return { ok: false, reason: "Unexpected field in off switch file." };
    }
    return { ok: true, value: { format: 1, state: "off" } };
  }
  if (state === "on") {
    if (
      keys.some((key) => key !== "format" && key !== "state" && key !== "until")
    ) {
      return { ok: false, reason: "Unexpected field in on switch file." };
    }
    const until = parseOnUntil(raw);
    if (!until.ok) return until;
    return { ok: true, value: { format: 1, state: "on", until: until.value } };
  }
  return { ok: false, reason: "Switch state must be on or off." };
}

function readSwitchFile(stateRoot: string, files: Host["files"]): SwitchRead {
  const path = join(stateRoot, switchFileName);
  try {
    const read = files.readCapped(path, switchMaxBytes);
    if (read.kind === "oversized") return { kind: "unreadable" };
    const parsed = parseSwitchFile(read.text);
    return parsed.ok
      ? { kind: "read", file: parsed.value }
      : { kind: "unreadable" };
  } catch (error) {
    return errorCode(error) === "ENOENT"
      ? { kind: "missing" }
      : { kind: "unreadable" };
  }
}

export function switchFileMatches(
  stateRoot: string,
  expected: SwitchFile,
  files: Host["files"],
): boolean {
  const read = readSwitchFile(stateRoot, files);
  if (read.kind !== "read") return false;
  if (expected.state === "off") return read.file.state === "off";
  if (read.file.state !== "on") return false;
  const actualUntil = read.file.until === null ? null : read.file.until.value;
  const expectedUntil = expected.until === null ? null : expected.until.value;
  return actualUntil === expectedUntil;
}

export function writeSwitchFile(
  stateRoot: string,
  file: SwitchFile,
  host: Pick<Host, "files" | "newId">,
): SwitchWriteResult {
  const final = join(stateRoot, switchFileName);
  const temp = join(stateRoot, `.switch.${host.newId()}.json.tmp`);
  let ancestors: readonly string[];
  try {
    ancestors = host.files.makeFolder(stateRoot, {
      existingMode: "preserve-existing",
    });
    host.files.writeNew(temp, formatSwitchFile(file));
    host.files.rename(temp, final);
  } catch (error) {
    return { kind: "failed", detail: errorCode(error) };
  }
  try {
    host.files.syncFolder(stateRoot);
    for (const ancestor of ancestors) host.files.syncFolder(ancestor);
  } catch (error) {
    return {
      kind: "written-unconfirmed",
      path: final,
      detail: errorCode(error),
    };
  }
  return { kind: "written", path: final };
}

export function evaluateSwitch(
  host: Pick<Host, "recording" | "files" | "now">,
  stateRoot: string,
): SwitchStatus {
  switch (host.recording.kind) {
    case "on":
      return {
        state: "on",
        until: null,
        reason: "variable",
        ignoredVariable: null,
      };
    case "off":
      return {
        state: "off",
        until: null,
        reason: "variable",
        ignoredVariable: null,
      };
    case "unset":
    case "invalid": {
      const ignoredVariable =
        host.recording.kind === "invalid" ? host.recording.raw : null;
      const stored = readSwitchFile(stateRoot, host.files);
      if (stored.kind === "missing") {
        return {
          state: "off",
          until: null,
          reason: "missing",
          ignoredVariable,
        };
      }
      if (stored.kind === "unreadable") {
        return {
          state: "off",
          until: null,
          reason: "unreadable",
          ignoredVariable,
        };
      }
      if (stored.file.state === "off") {
        return { state: "off", until: null, reason: "file", ignoredVariable };
      }
      const until = stored.file.until;
      if (until === null) {
        return { state: "on", until: null, reason: "file", ignoredVariable };
      }
      const today = melbourneToday(host.now());
      if (today.value > until.value) {
        return {
          state: "off",
          until: until.value,
          reason: "expired",
          ignoredVariable,
        };
      }
      return {
        state: "on",
        until: until.value,
        reason: "file",
        ignoredVariable,
      };
    }
    default: {
      const unhandled: never = host.recording;
      throw new Error(`Unexpected recording override: ${String(unhandled)}`);
    }
  }
}

export function statusMessage(status: SwitchStatus): string {
  const untilPart =
    status.until === null
      ? ""
      : ` (until ${status.until}, Australia/Melbourne)`;
  const ignoredPart =
    status.ignoredVariable === null
      ? ""
      : ` NATHANVALE_SKILLS_RECORDING=${status.ignoredVariable} is not on or off and was treated as unset.`;
  return `Recording is ${status.state}${untilPart}; reason: ${status.reason}.${ignoredPart}`;
}

export function statusData(status: SwitchStatus): {
  readonly state: "on" | "off";
  readonly until: string | null;
  readonly reason: SwitchReason;
  readonly ignoredVariable?: string;
} {
  return status.ignoredVariable === null
    ? { state: status.state, until: status.until, reason: status.reason }
    : {
        state: status.state,
        until: status.until,
        reason: status.reason,
        ignoredVariable: status.ignoredVariable,
      };
}
