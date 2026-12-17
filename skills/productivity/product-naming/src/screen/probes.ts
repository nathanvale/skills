import { DEFAULT_RDAP_TLDS } from "./brands.ts";
import type { CandidateName, Milliseconds } from "./brands.ts";
import type { FetchLike } from "./ports.ts";
import {
  classifyStatusFromHttp,
  rdapUrlForDomain,
  similarNameVariants,
} from "./rules.ts";
import type {
  AvailabilityStatus,
  PrimaryRegistry,
  RdapDomainStatus,
} from "./rules.ts";

async function probeStatus(options: {
  readonly fetchLike: FetchLike;
  readonly url: string;
  readonly method: "HEAD" | "GET";
  readonly headers: Readonly<Record<string, string>>;
  readonly timeoutMs: Milliseconds;
}): Promise<AvailabilityStatus> {
  try {
    const response = await options.fetchLike(options.url, {
      method: options.method,
      headers: options.headers,
      redirect: "manual",
      signal: AbortSignal.timeout(options.timeoutMs.value),
    });
    const status = classifyStatusFromHttp(response.status);
    if (options.method === "GET") {
      await response.cancel?.();
    }
    return status;
  } catch {
    return "unknown";
  }
}

function registryUrlFor(options: {
  readonly registry: PrimaryRegistry;
  readonly packageName: string;
}): string {
  const encoded = encodeURIComponent(options.packageName);
  switch (options.registry) {
    case "npm":
      return `https://registry.npmjs.org/${encoded}`;
    case "pypi":
      return `https://pypi.org/pypi/${encoded}/json`;
    case "crates":
      return `https://crates.io/api/v1/crates/${encoded}`;
    default: {
      const unhandled: never = options.registry;
      return unhandled;
    }
  }
}

export async function checkRegistry(options: {
  readonly fetchLike: FetchLike;
  readonly registry: PrimaryRegistry;
  readonly packageName: string;
  readonly userAgent: string;
  readonly timeoutMs: Milliseconds;
}): Promise<AvailabilityStatus> {
  return probeStatus({
    fetchLike: options.fetchLike,
    url: registryUrlFor({
      registry: options.registry,
      packageName: options.packageName,
    }),
    method: "HEAD",
    headers: { "User-Agent": options.userAgent },
    timeoutMs: options.timeoutMs,
  });
}

type SimilarNameProbeResult = {
  readonly hits: readonly string[];
  readonly status: AvailabilityStatus;
};

export async function checkNpmSimilar(options: {
  readonly fetchLike: FetchLike;
  readonly name: CandidateName;
  readonly userAgent: string;
  readonly timeoutMs: Milliseconds;
}): Promise<SimilarNameProbeResult> {
  const variants = similarNameVariants(options.name);
  if (variants.length === 0) return { hits: [], status: "free" };
  const statuses = await Promise.all(
    variants.map(async (variant) => ({
      variant,
      status: await checkRegistry({
        fetchLike: options.fetchLike,
        registry: "npm",
        packageName: variant,
        userAgent: options.userAgent,
        timeoutMs: options.timeoutMs,
      }),
    })),
  );
  const hits: string[] = [];
  let hasRateLimited = false;
  let hasUnknown = false;
  for (const item of statuses) {
    if (item.status === "taken") {
      hits.push(item.variant);
    } else if (item.status === "rate-limited") {
      hasRateLimited = true;
    } else if (item.status === "unknown") {
      hasUnknown = true;
    }
  }
  if (hits.length > 0) {
    return { hits, status: "taken" };
  }
  if (hasRateLimited) {
    return { hits: [], status: "rate-limited" };
  }
  if (hasUnknown) {
    return { hits: [], status: "unknown" };
  }
  return { hits: [], status: "free" };
}

export async function checkRdapDomains(options: {
  readonly fetchLike: FetchLike;
  readonly name: CandidateName;
  readonly userAgent: string;
  readonly timeoutMs: Milliseconds;
}): Promise<readonly RdapDomainStatus[]> {
  return Promise.all(
    DEFAULT_RDAP_TLDS.map(async (tld) => {
      const domain = `${options.name.value}.${tld}`;
      const url = rdapUrlForDomain({ name: options.name, tld });
      const status = await probeStatus({
        fetchLike: options.fetchLike,
        url,
        method: "GET",
        headers: {
          Accept: "application/rdap+json",
          "User-Agent": options.userAgent,
        },
        timeoutMs: options.timeoutMs,
      });
      return { domain, tld, status };
    }),
  );
}
