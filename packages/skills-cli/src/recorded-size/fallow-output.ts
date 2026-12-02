import { posix } from "node:path";
import type { FindingMetric } from "./rules.ts";
import { errorText, ownEntries, parseJson, refuse } from "./rules.ts";

export const settingsFiles = [
  ".fallowrc.json",
  ".fallowrc.jsonc",
  "fallow.toml",
  ".fallow.toml",
] as const;
export const ignoreFiles: ReadonlySet<string> = new Set([
  ".gitignore",
  ".ignore",
]);
export const pinnedFallowRepair =
  "Repair: install the pinned fallow with bun install --frozen-lockfile, then run this check again.";

export const fallowFailed = "DOMAIN_RECORDED_SIZE_FALLOW_FAILED";
export const settingsInvalid = "DOMAIN_RECORDED_SIZE_SETTINGS_INVALID";
const regularModes = new Set(["100644", "100755"]);
const markerReplacements: readonly (readonly [string, string])[] = [
  ["fallow-ignore-next-line", "fallow-inert-next-line"],
  ["fallow-ignore-file", "fallow-inert-file"],
];
const strictUtf8 = new TextDecoder("utf-8", { fatal: true });

export type TreeEntry = { readonly mode: string; readonly oid: string };

function fallowRecord(
  value: unknown,
  where: string,
  shape: string,
): ReadonlyMap<string, unknown> {
  return (
    ownEntries(value) ??
    refuse(fallowFailed, `${where} is not ${shape}. ${pinnedFallowRepair}`)
  );
}

function badField(where: string, field: string): never {
  return refuse(
    fallowFailed,
    `${where} has invalid field "${field}". ${pinnedFallowRepair}`,
  );
}

function fallowJson(stdout: string, where: string): unknown {
  return parseJson(stdout, where, fallowFailed, pinnedFallowRepair);
}

function metricNumber(
  own: ReadonlyMap<string, unknown>,
  key: string,
  where: string,
): number {
  const value = own.get(key);
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : badField(where, key);
}

function nonEmptyText(
  own: ReadonlyMap<string, unknown>,
  key: string,
  where: string,
): string {
  const value = own.get(key);
  return typeof value === "string" && value !== ""
    ? value
    : badField(where, key);
}

function metricOf(
  own: ReadonlyMap<string, unknown>,
  where: string,
): FindingMetric {
  return {
    lineCount: metricNumber(own, "line_count", where),
    cyclomatic: metricNumber(own, "cyclomatic", where),
    cognitive: metricNumber(own, "cognitive", where),
  };
}

function addMetric(
  byIdentity: Map<string, FindingMetric[]>,
  key: string,
  metric: FindingMetric,
): void {
  const list = byIdentity.get(key);
  if (list === undefined) byIdentity.set(key, [metric]);
  else list.push(metric);
}

function listField(
  root: ReadonlyMap<string, unknown>,
  field: string,
  where: string,
): readonly unknown[] {
  const list = root.get(field);
  return Array.isArray(list) ? list : badField(where, field);
}

function addActiveOverrides(
  root: ReadonlyMap<string, unknown>,
  byIdentity: Map<string, FindingMetric[]>,
  where: string,
): void {
  if (root.get("threshold_overrides") === undefined) return;
  for (const item of listField(root, "threshold_overrides", where)) {
    const own = fallowRecord(item, where, "a threshold override");
    if (own.get("status") !== "active") continue;
    const key = `${nonEmptyText(own, "path", where)}\0${nonEmptyText(own, "function", where)}`;
    const metrics = fallowRecord(own.get("metrics"), where, "override metrics");
    addMetric(byIdentity, key, metricOf(metrics, where));
  }
}

export function parseFallowFindings(
  stdout: string,
  revision: string,
): ReadonlyMap<string, readonly FindingMetric[]> {
  const where = `fallow health output at ${revision}`;
  const root = fallowRecord(
    fallowJson(stdout, where),
    where,
    '{ "findings": [...] }',
  );
  const byIdentity = new Map<string, FindingMetric[]>();
  for (const item of listField(root, "findings", where)) {
    const own = fallowRecord(item, where, "a finding");
    const key = `${nonEmptyText(own, "path", where)}\0${nonEmptyText(own, "name", where)}`;
    addMetric(byIdentity, key, metricOf(own, where));
  }
  addActiveOverrides(root, byIdentity, where);
  return byIdentity;
}

function suppressionLine(item: unknown, where: string): number {
  const line = fallowRecord(item, where, "a suppression").get("line");
  return typeof line === "number" && Number.isSafeInteger(line) && line >= 1
    ? line
    : badField(where, "line");
}

function fileSuppressions(
  entry: unknown,
  where: string,
): readonly [string, readonly number[]] {
  const record = fallowRecord(entry, where, "a file suppression entry");
  const path = nonEmptyText(record, "path", where);
  const lines = listField(record, "suppressions", where).map((item) =>
    suppressionLine(item, where),
  );
  return [path, lines];
}

export function parseReportedMarkers(
  stdout: string,
  revision: string,
): ReadonlyMap<string, ReadonlySet<number>> {
  const where = `fallow suppressions output at ${revision}`;
  const root = fallowRecord(
    fallowJson(stdout, where),
    where,
    '{ "files": [...] }',
  );
  const byFile = new Map<string, Set<number>>();
  for (const entry of listField(root, "files", where)) {
    const [path, lines] = fileSuppressions(entry, where);
    if (lines.length === 0) continue;
    const held = byFile.get(path) ?? new Set<number>();
    for (const line of lines) held.add(line);
    byFile.set(path, held);
  }
  return byFile;
}

function inertMarkerOnLine(line: string): string {
  let updated = line;
  for (const [marker, inert] of markerReplacements)
    updated = updated.replaceAll(marker, inert);
  return updated;
}

export function inertLines(
  text: string,
  path: string,
  lineNumbers: ReadonlySet<number>,
  revision: string,
): string {
  const lines = text.split("\n");
  for (const lineNumber of lineNumbers) {
    const where = `fallow suppressions at ${revision} reported ${path}:${String(lineNumber)}`;
    const current =
      lines[lineNumber - 1] ??
      refuse(
        fallowFailed,
        `${where}, past the end of the file. ${pinnedFallowRepair}`,
      );
    const updated = inertMarkerOnLine(current);
    if (updated === current)
      refuse(
        fallowFailed,
        `${where}, which holds no recognised fallow-ignore marker. Repair: teach packages/skills-cli/src/recorded-size/fallow-output.ts this marker, then run this check again.`,
      );
    lines[lineNumber - 1] = updated;
  }
  return lines.join("\n");
}

export function parseTreeEntries(listed: string): Map<string, TreeEntry> {
  const entries = new Map<string, TreeEntry>();
  for (const line of listed.split("\0")) {
    const tab = line.indexOf("\t");
    if (tab === -1) continue;
    const [mode = "", , oid = ""] = line.slice(0, tab).split(" ");
    entries.set(line.slice(tab + 1), { mode, oid });
  }
  return entries;
}

export function requireRegularFile(
  entry: TreeEntry,
  path: string,
  revision: string,
): void {
  if (regularModes.has(entry.mode)) return;
  const kind =
    entry.mode === "120000"
      ? "a symbolic link"
      : `not a regular file (git mode ${entry.mode})`;
  refuse(
    settingsInvalid,
    `${path} at ${revision} is ${kind}, so the recorded size check refuses to read it. Repair: commit ${path} as a regular file in the base revision, then run this check again.`,
  );
}

function settingsText(bytes: Uint8Array, path: string, revision: string) {
  try {
    return strictUtf8.decode(bytes);
  } catch (error) {
    return refuse(
      settingsInvalid,
      `${path} at ${revision} is not valid UTF-8: ${errorText(error)}. Repair: commit ${path} as UTF-8 in the base revision, then run this check again.`,
    );
  }
}

function parseSettings(text: string, path: string, revision: string): unknown {
  try {
    if (path.endsWith(".toml")) return Bun.TOML.parse(text);
    if (path.endsWith(".jsonc")) return Bun.JSONC.parse(text);
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch (error) {
    return refuse(
      settingsInvalid,
      `${path} at ${revision} is not valid settings syntax: ${errorText(error)}. Repair: fix ${path} in the base revision, then run this check again.`,
    );
  }
}

export function settingsExtends(
  bytes: Uint8Array,
  path: string,
  revision: string,
): readonly string[] {
  const parsed = parseSettings(
    settingsText(bytes, path, revision),
    path,
    revision,
  );
  const raw = ownEntries(parsed)?.get("extends");
  if (raw === undefined || raw === null) return [];
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw) && raw.every((item) => typeof item === "string"))
    return raw;
  return refuse(
    settingsInvalid,
    `${path} at ${revision} has an invalid "extends" field. Repair: set "extends" to a path string or array of path strings, then run this check again.`,
  );
}

function leavesRepository(specifier: string): boolean {
  return (
    specifier === "" ||
    specifier.includes("\0") ||
    specifier.includes("\\") ||
    specifier.startsWith("/") ||
    /^[A-Za-z]:/.test(specifier)
  );
}

function escapesRoot(normalized: string): boolean {
  return (
    normalized === "" ||
    normalized === "." ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.startsWith("/")
  );
}

export function extendedRepositoryPath(
  fromFile: string,
  specifier: string,
  revision: string,
): string | undefined {
  if (/^(?:npm:|https?:\/\/)/.test(specifier)) return undefined;
  const folder = posix.dirname(fromFile);
  const normalized = leavesRepository(specifier)
    ? ""
    : posix.normalize(folder === "." ? specifier : `${folder}/${specifier}`);
  if (escapesRoot(normalized))
    refuse(
      settingsInvalid,
      `${fromFile} at ${revision} extends "${specifier}", which leaves the repository. Repair: extend a regular file inside the repository, then run this check again.`,
    );
  return normalized;
}
