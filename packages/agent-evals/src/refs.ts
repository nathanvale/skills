const fullSha = /^[0-9a-f]{40}$/;
const shortHex = /^[0-9a-f]{7,39}$/;

export function shaFromLsRemote(listing: string, ref: string): string | null {
  const lines = listing
    .split("\n")
    .map((line) => line.split("\t"))
    .filter(
      (parts): parts is [string, string] =>
        parts.length === 2 && fullSha.test(parts[0] ?? ""),
    );
  const wanted = [
    `refs/tags/${ref}^{}`,
    `refs/tags/${ref}`,
    `refs/heads/${ref}`,
    ref,
  ];
  for (const name of wanted) {
    const match = lines.find(([, refName]) => refName === name);
    if (match !== undefined) return match[0];
  }
  return null;
}

export function looksLikeSha(ref: string): boolean {
  return fullSha.test(ref) || shortHex.test(ref);
}

export function refSlug(ref: string, commit: string): string {
  if (looksLikeSha(ref)) return commit.slice(0, 7);
  return ref.replaceAll("/", "-").replaceAll(/[^A-Za-z0-9._-]/g, "_");
}

export function melbourneDate(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Melbourne",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
