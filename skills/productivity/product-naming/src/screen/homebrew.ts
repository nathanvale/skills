import type { Milliseconds } from "./brands.ts";
import type { FetchLike } from "./ports.ts";
import { readOwnProperty } from "./rules.ts";

const BREW_FORMULAS_URL = "https://formulae.brew.sh/api/formula.json";
const BREW_CASKS_URL = "https://formulae.brew.sh/api/cask.json";

export type HomebrewIndex =
  | { readonly status: "loaded"; readonly names: ReadonlySet<string> }
  | { readonly status: "partial"; readonly names: ReadonlySet<string> }
  | { readonly status: "unavailable" };

function collectFormulaNames(payload: unknown, names: Set<string>): void {
  if (!Array.isArray(payload)) return;
  for (const item of payload) {
    const name = readOwnProperty(item, "name");
    if (typeof name !== "string") continue;
    names.add(name.toLowerCase());
    const aliases = readOwnProperty(item, "aliases");
    if (!Array.isArray(aliases)) continue;
    for (const alias of aliases) {
      if (typeof alias === "string") names.add(alias.toLowerCase());
    }
  }
}

function collectCaskNames(payload: unknown, names: Set<string>): void {
  if (!Array.isArray(payload)) return;
  for (const item of payload) {
    const token = readOwnProperty(item, "token");
    if (typeof token === "string") names.add(token.toLowerCase());
  }
}

export async function loadHomebrewIndex(options: {
  readonly fetchLike: FetchLike;
  readonly userAgent: string;
  readonly timeoutMs: Milliseconds;
}): Promise<HomebrewIndex> {
  const names = new Set<string>();
  try {
    const init = {
      method: "GET" as const,
      headers: { "User-Agent": options.userAgent },
      signal: AbortSignal.timeout(options.timeoutMs.value),
    };
    const [formulasRes, casksRes] = await Promise.all([
      options.fetchLike(BREW_FORMULAS_URL, init),
      options.fetchLike(BREW_CASKS_URL, init),
    ]);
    if (!formulasRes.ok && !casksRes.ok) {
      return { status: "unavailable" };
    }
    if (formulasRes.ok) {
      collectFormulaNames(await formulasRes.json(), names);
    }
    if (casksRes.ok) {
      collectCaskNames(await casksRes.json(), names);
    }
    if (formulasRes.ok && casksRes.ok) {
      return { status: "loaded", names };
    }
    return { status: "partial", names };
  } catch {
    return { status: "unavailable" };
  }
}
