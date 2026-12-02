export type ClaudeMetrics = {
  readonly turns: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheCreationTokens: number;
  readonly cacheReadTokens: number;
  readonly costUsd: number;
  readonly durationMs: number;
  readonly isError: boolean;
  readonly subtype: string;
  readonly resultText: string;
};

export type ClaudeParse =
  | { readonly ok: true; readonly metrics: ClaudeMetrics }
  | { readonly ok: false; readonly cause: string };

function fieldsOf(value: unknown): Map<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return new Map();
  return new Map<string, unknown>(Object.entries(value));
}

function numberField(
  record: Map<string, unknown>,
  key: string,
): number | undefined {
  const value = record.get(key);
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function parseJson(stdout: string): unknown {
  try {
    const value: unknown = JSON.parse(stdout);
    return value;
  } catch {
    return undefined;
  }
}

function missingNumbers(
  record: Map<string, unknown>,
  keys: readonly string[],
): string[] {
  return keys.filter((key) => numberField(record, key) === undefined);
}

const topNumbers = ["num_turns", "total_cost_usd", "duration_ms"] as const;
const usageNumbers = [
  "input_tokens",
  "output_tokens",
  "cache_creation_input_tokens",
  "cache_read_input_tokens",
] as const;

export function parseClaudeResult(stdout: string): ClaudeParse {
  if (stdout.trim() === "")
    return { ok: false, cause: "claude printed nothing on stdout" };
  const body = fieldsOf(parseJson(stdout.trim()));
  if (body.get("type") !== "result")
    return {
      ok: false,
      cause: `claude stdout is not a result object: ${stdout.trim().slice(0, 120)}`,
    };
  const usage = fieldsOf(body.get("usage"));
  const missing = [
    ...missingNumbers(body, topNumbers),
    ...missingNumbers(usage, usageNumbers).map((key) => `usage.${key}`),
  ];
  if (missing.length > 0)
    return {
      ok: false,
      cause: `claude result lacks numeric ${missing.join(", ")}`,
    };
  const result = body.get("result");
  const subtype = body.get("subtype");
  return {
    ok: true,
    metrics: {
      turns: numberField(body, "num_turns") ?? 0,
      inputTokens: numberField(usage, "input_tokens") ?? 0,
      outputTokens: numberField(usage, "output_tokens") ?? 0,
      cacheCreationTokens:
        numberField(usage, "cache_creation_input_tokens") ?? 0,
      cacheReadTokens: numberField(usage, "cache_read_input_tokens") ?? 0,
      costUsd: numberField(body, "total_cost_usd") ?? 0,
      durationMs: numberField(body, "duration_ms") ?? 0,
      isError: body.get("is_error") === true,
      subtype: typeof subtype === "string" ? subtype : "unknown",
      resultText: typeof result === "string" ? result : "",
    },
  };
}
