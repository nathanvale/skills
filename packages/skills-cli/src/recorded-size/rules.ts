export const healthFile = "recorded-hits/fallow-health.json";
export const eslintFile = "recorded-hits/eslint-suppressions.json";

type RecordedSizeCause =
  | "DOMAIN_RECORDED_SIZE_GIT_FAILED"
  | "DOMAIN_RECORDED_SIZE_FILE_INVALID"
  | "DOMAIN_RECORDED_SIZE_SETTINGS_INVALID"
  | "DOMAIN_RECORDED_SIZE_FALLOW_FAILED"
  | "DOMAIN_PROGRAM_MISSING";

export class RecordedSizeRefusal extends Error {
  readonly causeCode: RecordedSizeCause;

  constructor(causeCode: RecordedSizeCause, message: string) {
    super(message);
    this.causeCode = causeCode;
  }
}

export function refuse(cause: RecordedSizeCause, message: string): never {
  throw new RecordedSizeRefusal(cause, message);
}

type CountEntry = {
  readonly count: number;
  readonly approved: string | undefined;
};
export type CountTable = ReadonlyMap<string, ReadonlyMap<string, CountEntry>>;
export type FindingMetric = {
  readonly lineCount: number;
  readonly cyclomatic: number;
  readonly cognitive: number;
};
export type Revisions = { readonly base: string; readonly head: string };
type HealthComparison = {
  readonly revisions: Revisions;
  readonly baseHealth: CountTable;
  readonly headHealth: CountTable | undefined;
  readonly baseMetrics: ReadonlyMap<string, readonly FindingMetric[]>;
  readonly headMetrics: ReadonlyMap<string, readonly FindingMetric[]>;
  readonly renames: ReadonlyMap<string, string>;
};

const healthKeys = [
  "kind",
  "finding_counts",
  "identity_finding_counts",
  "runtime_coverage_findings",
  "target_keys",
  "approved",
  "file_lines_categories",
];
const unreadHealthKeys = new Set(["approved", "file_lines_categories"]);
const fileInvalid = "DOMAIN_RECORDED_SIZE_FILE_INVALID";

const byCodeUnit = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function parseJson(
  text: string,
  where: string,
  cause: RecordedSizeCause,
  repair: string,
): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch (error) {
    return refuse(
      cause,
      `${where} is not valid JSON: ${errorText(error)}. ${repair}`,
    );
  }
}

function refuseShape(where: string, shape: string): never {
  return refuse(
    fileInvalid,
    `${where} is not ${shape}, so the recorded size check cannot read it. Repair: restore that shape, then run this check again.`,
  );
}

export function ownEntries(value: unknown): Map<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return undefined;
  return new Map<string, unknown>(Object.entries(value));
}

function shapedMap(
  value: unknown,
  where: string,
  shape: string,
  keys?: readonly string[],
): Map<string, unknown> {
  const own = ownEntries(value);
  if (own === undefined) return refuseShape(where, shape);
  if (keys !== undefined && [...own.keys()].some((key) => !keys.includes(key)))
    return refuseShape(where, shape);
  return own;
}

function parseCountEntry(
  value: unknown,
  where: string,
  shape: string,
): CountEntry {
  const own = shapedMap(value, where, shape, ["count", "approved"]);
  const count = own.get("count");
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
    return refuseShape(where, shape);
  const approved = own.get("approved");
  if (approved !== undefined && typeof approved !== "string")
    return refuseShape(where, shape);
  const trimmed = approved?.trim();
  return { count, approved: trimmed === "" ? undefined : trimmed };
}

function parseCountTable(
  value: unknown,
  where: string,
  shape: string,
): CountTable {
  const table = new Map<string, Map<string, CountEntry>>();
  for (const [key, kindsValue] of shapedMap(value, where, shape)) {
    const kinds = new Map<string, CountEntry>();
    for (const [kind, record] of shapedMap(kindsValue, where, shape))
      kinds.set(kind, parseCountEntry(record, where, shape));
    table.set(key, kinds);
  }
  return table;
}

const jsonRepair = "Repair: restore valid JSON, then run this check again.";

function requireStringLists(
  own: ReadonlyMap<string, unknown>,
  where: string,
  shape: string,
): void {
  for (const field of ["runtime_coverage_findings", "target_keys"]) {
    const list = own.get(field);
    if (!Array.isArray(list) || list.some((item) => typeof item !== "string"))
      refuseShape(where, shape);
  }
}

export function parseHealthHits(text: string, revision: string): CountTable {
  const where = `${healthFile} at ${revision}`;
  const keyList = healthKeys
    .map((key) => (unreadHealthKeys.has(key) ? `${key}?` : key))
    .join(", ");
  const shape = `{ ${keyList} } as fallow health --baseline-mode identity --save-baseline writes it`;
  const own = shapedMap(
    parseJson(text, where, fileInvalid, jsonRepair),
    where,
    shape,
    healthKeys,
  );
  if (own.get("kind") !== "health") return refuseShape(where, shape);
  const counts = own.get("finding_counts");
  const findingCounts =
    counts === undefined ? undefined : parseCountTable(counts, where, shape);
  requireStringLists(own, where, shape);
  const identities = own.get("identity_finding_counts");
  if (identities !== undefined)
    return parseCountTable(identities, where, shape);
  if (findingCounts !== undefined && findingCounts.size > 0)
    return refuseShape(where, shape);
  return new Map();
}

export function parseSuppressionCounts(
  text: string,
  revision: string,
): CountTable {
  const where = `${eslintFile} at ${revision}`;
  return parseCountTable(
    parseJson(text, where, fileInvalid, jsonRepair),
    where,
    '{ "<path>": { "<rule>": { count, approved? } } }',
  );
}

export function recordedIdentities(baseHealth: CountTable): string[] {
  return [...baseHealth.entries()]
    .filter(([, kinds]) => [...kinds.values()].some((entry) => entry.count > 0))
    .map(([identity]) => identity)
    .toSorted(byCodeUnit);
}

export function metricGrowth(
  baseValues: readonly number[],
  headValues: readonly number[],
): readonly [number, number] | undefined {
  const before = baseValues.toSorted((a, b) => b - a);
  const after = headValues.toSorted((a, b) => b - a);
  for (const [index, value] of after.entries()) {
    const was = before[index] ?? 0;
    if (value > was) return [was, value];
  }
  return undefined;
}

const fileChecks: readonly (readonly [
  string,
  (metric: FindingMetric) => number,
])[] = [["file lines", (metric) => metric.lineCount]];
const functionChecks: readonly (readonly [
  string,
  (metric: FindingMetric) => number,
])[] = [
  ["function lines", (metric) => metric.lineCount],
  ["cyclomatic complexity", (metric) => metric.cyclomatic],
  ["cognitive complexity", (metric) => metric.cognitive],
];

function grownMetricsFor(
  name: string,
  baseList: readonly FindingMetric[],
  headList: readonly FindingMetric[],
): string[] {
  const checks = name === "<file>" ? fileChecks : functionChecks;
  return checks.flatMap(([label, read]) => {
    const change = metricGrowth(baseList.map(read), headList.map(read));
    return change === undefined
      ? []
      : [`${label} ${String(change[0])} to ${String(change[1])}`];
  });
}

function hasNewHealthApproval(
  baseKinds: ReadonlyMap<string, CountEntry> | undefined,
  headKinds: ReadonlyMap<string, CountEntry> | undefined,
): boolean {
  if (headKinds === undefined) return false;
  const held = new Set<string>();
  for (const entry of baseKinds?.values() ?? [])
    if (entry.approved !== undefined) held.add(entry.approved);
  return [...headKinds.values()].some(
    (entry) => entry.approved !== undefined && !held.has(entry.approved),
  );
}

function hasAnyHealthApproval(
  data: HealthComparison,
  baseIdentity: string,
  identities: readonly string[],
): boolean {
  const baseKinds = data.baseHealth.get(baseIdentity);
  return identities.some((identity) =>
    hasNewHealthApproval(baseKinds, data.headHealth?.get(identity)),
  );
}

function splitIdentity(identity: string): readonly [string, string] {
  const separator = identity.indexOf("\0");
  return separator === -1
    ? [identity, ""]
    : [identity.slice(0, separator), identity.slice(separator + 1)];
}

function repairFor(target: string): string {
  return `Repair: shrink ${target}, or make a reviewed change that gives its entry in ${healthFile} a new "approved" field naming the ticket or pull request and its reason.`;
}

function replacedGrowth(
  identity: string,
  name: string,
  baseList: readonly FindingMetric[],
  data: HealthComparison,
): string | undefined {
  if (name === "<file>" || name === "") return undefined;
  const suffix = `\0${name}`;
  for (const other of [...data.headMetrics.keys()].toSorted(byCodeUnit)) {
    if (!other.endsWith(suffix)) continue;
    const otherHead = data.headMetrics.get(other) ?? [];
    if (otherHead.length <= (data.baseMetrics.get(other)?.length ?? 0))
      continue;
    const grown = grownMetricsFor(name, baseList, otherHead);
    if (grown.length === 0) continue;
    if (hasAnyHealthApproval(data, identity, [other, identity])) continue;
    const [path] = splitIdentity(identity);
    const [otherPath] = splitIdentity(other);
    const { base, head } = data.revisions;
    return `${healthFile}: ${path} function ${name} was replaced by a larger function ${name} in ${otherPath} from ${base} to ${head}: ${grown.join(", ")}. ${repairFor(`${name} in ${otherPath}`)}`;
  }
  return undefined;
}

export function healthRefusalFor(
  identity: string,
  data: HealthComparison,
): string | undefined {
  const [path, name] = splitIdentity(identity);
  const headPath = data.renames.get(path) ?? path;
  const headIdentity = `${headPath}\0${name}`;
  const baseList = data.baseMetrics.get(identity) ?? [];
  const headList = data.headMetrics.get(headIdentity) ?? [];
  if (headList.length === 0)
    return replacedGrowth(identity, name, baseList, data);
  const grown = grownMetricsFor(name, baseList, headList);
  const identities =
    headIdentity === identity ? [identity] : [headIdentity, identity];
  if (grown.length === 0 || hasAnyHealthApproval(data, identity, identities))
    return undefined;
  const isFile = name === "<file>";
  const finding = isFile ? "(<file>)" : `function ${name}`;
  const renamed = headPath === path ? "" : ` (renamed to ${headPath})`;
  const { base, head } = data.revisions;
  return `${healthFile}: ${path} ${finding}${renamed} grew from ${base} to ${head}: ${grown.join(", ")}. ${repairFor(isFile ? headPath : `${name} in ${headPath}`)}`;
}

function suppressionRefusalFor(
  file: string,
  rule: string,
  headEntry: CountEntry,
  baseEntry: CountEntry | undefined,
  revisions: Revisions,
): string | undefined {
  const baseCount = baseEntry?.count ?? 0;
  const newlyApproved =
    headEntry.approved !== undefined &&
    headEntry.approved !== baseEntry?.approved;
  if (headEntry.count <= baseCount || newlyApproved) return undefined;
  const shrink =
    baseCount === 0
      ? "fix the lint error and remove the suppression"
      : `fix the lint error to shrink the count to ${String(baseCount)} or fewer`;
  return `${eslintFile}: ${file} rule ${rule} suppression count grew from ${String(baseCount)} at ${revisions.base} to ${String(headEntry.count)} at ${revisions.head}. Repair: ${shrink}, or make a reviewed change that gives its entry in ${eslintFile} a new "approved" field naming the ticket or pull request and its reason.`;
}

export function suppressionRefusals(
  baseTable: CountTable | undefined,
  headTable: CountTable | undefined,
  revisions: Revisions,
): string[] {
  if (headTable === undefined) return [];
  return [...headTable.entries()]
    .toSorted(([a], [b]) => byCodeUnit(a, b))
    .flatMap(([file, rules]) =>
      [...rules.entries()]
        .toSorted(([a], [b]) => byCodeUnit(a, b))
        .flatMap(([rule, headEntry]) => {
          const refusal = suppressionRefusalFor(
            file,
            rule,
            headEntry,
            baseTable?.get(file)?.get(rule),
            revisions,
          );
          return refusal === undefined ? [] : [refusal];
        }),
    );
}

export function parseRenames(stdout: string): ReadonlyMap<string, string> {
  const fields = stdout.split("\0");
  if (fields.at(-1) === "") fields.pop();
  const renames = new Map<string, string>();
  for (let index = 0; index + 2 < fields.length; index += 3) {
    const [status, oldPath, newPath] = fields.slice(index, index + 3);
    if (status?.startsWith("R") && oldPath && newPath)
      renames.set(oldPath, newPath);
  }
  return renames;
}
