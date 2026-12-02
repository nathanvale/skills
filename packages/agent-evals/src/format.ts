export function grid(rows: readonly (readonly string[])[]): string {
  const widths = rows.reduce<number[]>(
    (sizes, row) =>
      row.map((cell, index) => Math.max(sizes[index] ?? 0, cell.length)),
    [],
  );
  return rows
    .map((row) =>
      row
        .map((cell, index) => cell.padEnd(widths[index] ?? 0))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}

export function tokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(2)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(Math.round(count));
}

export function dollars(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function duration(seconds: number): string {
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = String(whole % 60).padStart(2, "0");
  return minutes > 0 ? `${minutes}m${rest}s` : `${whole}s`;
}

export function shortSha(commit: string): string {
  return commit.slice(0, 7);
}
