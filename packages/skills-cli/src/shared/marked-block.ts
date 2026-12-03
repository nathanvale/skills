type BlockMarkers = { readonly begin: string; readonly end: string };

type BlockPlace =
  | { readonly kind: "none" }
  | { readonly kind: "one"; readonly begin: number; readonly end: number }
  | { readonly kind: "broken"; readonly reason: string };

export function blockMarkers(name: string): BlockMarkers {
  return { begin: `<!-- BEGIN:${name} -->`, end: `<!-- END:${name} -->` };
}

function withoutReturn(line: string): string {
  return line.endsWith("\r") ? line.slice(0, -1) : line;
}

function lineIndexes(lines: readonly string[], marker: string): number[] {
  return lines.flatMap((line, index) =>
    withoutReturn(line) === marker ? [index] : [],
  );
}

export function blockPlace(text: string, name: string): BlockPlace {
  const markers = blockMarkers(name);
  const lines = text.split("\n");
  const begins = lineIndexes(lines, markers.begin);
  const ends = lineIndexes(lines, markers.end);
  const [begin] = begins;
  const [end] = ends;
  if (begin === undefined && end === undefined) return { kind: "none" };
  if (begins.length > 1 || ends.length > 1)
    return { kind: "broken", reason: "a marker line appears more than once" };
  if (begin === undefined)
    return { kind: "broken", reason: "an END marker has no BEGIN" };
  if (end === undefined)
    return { kind: "broken", reason: "a BEGIN marker has no END" };
  if (end < begin)
    return { kind: "broken", reason: "the END marker comes before BEGIN" };
  return { kind: "one", begin, end };
}

export function withBlock(
  text: string,
  place: BlockPlace,
  block: string,
): string {
  if (place.kind === "broken") return text;
  if (place.kind === "none")
    return `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}\n${block}\n`;
  const lines = text.split("\n");
  return [
    ...lines.slice(0, place.begin),
    block,
    ...lines.slice(place.end + 1),
  ].join("\n");
}
