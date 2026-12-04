import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { checkoutRoot } from "../shared/programs.ts";
import { noEffects } from "../shared/repository-causes.ts";
import { blockMarkers, blockPlace, withBlock } from "../shared/marked-block.ts";

export const sourcesFolder = "skills/marked-blocks";
const copiesFile = `${sourcesFolder}/copies.json`;
const markerPrefix = "skills-blocks-";

export type BlockCopy = {
  readonly path: string;
  readonly current: string;
  readonly wanted: string;
  readonly drifted: readonly string[];
};

type Copies = ReadonlyMap<string, readonly string[]>;

type BlocksPlan =
  | ReturnType<typeof refused>
  | {
      readonly kind: "planned";
      readonly root: string;
      readonly files: readonly BlockCopy[];
      readonly stale: readonly BlockCopy[];
      readonly blocks: number;
    };

export const syncRepair =
  "run skills blocks sync (bun run blocks:sync), then commit the copies it rewrote.";

export const brokenRepair =
  "edit the named file by hand so it holds exactly one BEGIN marker line followed by one END marker line for the block, then run skills blocks sync (bun run blocks:sync).";

export const sourcesRepair = `give each block in ${copiesFile} a source file ${sourcesFolder}/<block>.md and each source an entry, listing copy paths inside the repository, then run skills blocks check (bun run blocks:check).`;

const blockName = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:@[a-z0-9]+(?:-[a-z0-9]+)*)?$/;

function sourceOf(block: string): string {
  return block.split("@")[0] ?? block;
}

function insideRepository(path: string): boolean {
  return (
    !isAbsolute(path) &&
    !path.includes("\\") &&
    path
      .split("/")
      .every((part) => part !== "" && part !== "." && part !== "..")
  );
}

function copiesOf(root: string): Copies | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(root, copiesFile), "utf8"));
  } catch {
    return `${copiesFile} (cannot be read as JSON)`;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return `${copiesFile} (is not an object of block names to copy paths)`;
  const copies = new Map<string, readonly string[]>();
  const problems: string[] = [];
  for (const [block, paths] of Object.entries(parsed)) {
    const valid =
      blockName.test(block) &&
      Array.isArray(paths) &&
      paths.length > 0 &&
      paths.every(
        (path: unknown) => typeof path === "string" && insideRepository(path),
      );
    if (valid)
      copies.set(
        block,
        paths.filter((path) => typeof path === "string"),
      );
    else
      problems.push(
        `${copiesFile} (${block}: needs a lowercase hyphenated name, with an optional @place, and a list of paths inside the repository)`,
      );
  }
  return problems.length > 0 ? problems.join(", ") : copies;
}

function sourceProblems(root: string, copies: Copies): string[] {
  const folder = join(root, sourcesFolder);
  const sources = readdirSync(folder)
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.slice(0, -".md".length));
  const named = [...copies.keys()].map(sourceOf);
  return [
    ...[...copies.keys()]
      .filter((block) => !sources.includes(sourceOf(block)))
      .map(
        (block) =>
          `${copiesFile} (${block}: has no source ${sourcesFolder}/${sourceOf(block)}.md)`,
      ),
    ...sources
      .filter((block) => !named.includes(block))
      .map(
        (block) =>
          `${sourcesFolder}/${block}.md (${block}: no copies.json entry names it)`,
      ),
  ];
}

function renderBlock(block: string, source: string): string {
  const markers = blockMarkers(`${markerPrefix}${block}`);
  return [markers.begin, "", source.replace(/\n+$/, ""), "", markers.end].join(
    "\n",
  );
}

type CopyReading =
  | { readonly kind: "read"; readonly copy: BlockCopy }
  | { readonly kind: "broken"; readonly words: readonly string[] };

type PlacedBlock = {
  readonly block: string;
  readonly begin: number;
  readonly end: number;
};

function withinRoot(realRoot: string, target: string): boolean {
  const rel = relative(realRoot, target);
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  );
}

export function resolveInsideRoot(
  root: string,
  path: string,
): string | undefined {
  try {
    const realRoot = realpathSync(root);
    let current = realRoot;
    const parts = path.split("/");
    for (const segment of parts.slice(0, -1)) {
      current = join(current, segment);
      if (!lstatSync(current).isDirectory()) return undefined;
    }
    const file = join(realRoot, path);
    if (!lstatSync(file).isFile()) return undefined;
    const realFile = realpathSync(file);
    return withinRoot(realRoot, realFile) ? realFile : undefined;
  } catch {
    return undefined;
  }
}

function overlappingProblems(
  path: string,
  places: readonly PlacedBlock[],
): string[] {
  const ordered = places.toSorted(
    (left, right) => left.begin - right.begin || left.end - right.end,
  );
  const problems: string[] = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    if (
      previous !== undefined &&
      current !== undefined &&
      current.begin <= previous.end
    )
      problems.push(
        `${path} (${previous.block}, ${current.block}: Block marker ranges overlap)`,
      );
  }
  return problems;
}

function validateBlocks(
  path: string,
  text: string,
  blocks: readonly string[],
): {
  readonly places: readonly PlacedBlock[];
  readonly broken: readonly string[];
} {
  const places: PlacedBlock[] = [];
  const broken: string[] = [];
  for (const block of blocks) {
    const place = blockPlace(text, `${markerPrefix}${block}`);
    if (place.kind === "none")
      broken.push(`${path} (${block}: it has no Block markers)`);
    else if (place.kind === "broken")
      broken.push(`${path} (${block}: ${place.reason})`);
    else places.push({ block, begin: place.begin, end: place.end });
  }
  if (broken.length > 0) return { places, broken };
  return { places, broken: overlappingProblems(path, places) };
}

function readCopy(
  root: string,
  path: string,
  blocks: readonly string[],
  sources: ReadonlyMap<string, string>,
): CopyReading {
  const file = resolveInsideRoot(root, path);
  if (file === undefined)
    return {
      kind: "broken",
      words: [
        `${path} (${blocks.join(", ")}: is missing, a symlink or not a regular file)`,
      ],
    };
  const current = readFileSync(file, "utf8");
  const initial = validateBlocks(path, current, blocks);
  if (initial.broken.length > 0)
    return { kind: "broken", words: initial.broken };
  let wanted = current;
  const drifted: string[] = [];
  for (const block of blocks) {
    const place = blockPlace(wanted, `${markerPrefix}${block}`);
    const rewritten = withBlock(
      wanted,
      place,
      renderBlock(block, sources.get(block) ?? ""),
    );
    if (rewritten !== wanted) drifted.push(block);
    wanted = rewritten;
  }
  const finalCheck = validateBlocks(path, wanted, blocks);
  return finalCheck.broken.length > 0
    ? { kind: "broken", words: finalCheck.broken }
    : { kind: "read", copy: { path, current, wanted, drifted } };
}

function readSources(
  root: string,
  copies: Copies,
): ReadonlyMap<string, string> | string {
  const sources = new Map<string, string>();
  const problems: string[] = [];
  for (const block of copies.keys()) {
    const source = sourceOf(block);
    const file = join(root, sourcesFolder, `${source}.md`);
    try {
      if (!lstatSync(file).isFile()) {
        problems.push(
          `${sourcesFolder}/${source}.md (${block}: is not a regular file)`,
        );
      } else {
        sources.set(block, readFileSync(file, "utf8"));
      }
    } catch {
      problems.push(
        `${sourcesFolder}/${source}.md (${block}: cannot be read)`,
      );
    }
  }
  return problems.length > 0 ? problems.join(", ") : sources;
}

export function blocksPlan(rootOption: string | undefined): BlocksPlan {
  const root = resolve(rootOption ?? checkoutRoot);
  const copies = copiesOf(root);
  if (typeof copies === "string") return refused("sources-invalid", copies);
  const missing = sourceProblems(root, copies);
  if (missing.length > 0) return refused("sources-invalid", missing.join(", "));
  const sources = readSources(root, copies);
  if (typeof sources === "string") return refused("sources-invalid", sources);
  const paths = [...new Set([...copies.values()].flat())].toSorted();
  const readings = paths.map((path) =>
    readCopy(
      root,
      path,
      [...copies.keys()]
        .filter((block) => copies.get(block)?.includes(path) === true)
        .toSorted(),
      sources,
    ),
  );
  const broken = readings.flatMap((reading) =>
    reading.kind === "broken" ? reading.words : [],
  );
  if (broken.length > 0) return refused("broken", broken.join(", "));
  const files = readings.flatMap((reading) =>
    reading.kind === "read" ? [reading.copy] : [],
  );
  return {
    kind: "planned",
    root,
    files,
    stale: files.filter((file) => file.current !== file.wanted),
    blocks: [...copies.values()].reduce(
      (total, list) => total + list.length,
      0,
    ),
  };
}

export function driftWords(stale: readonly BlockCopy[]): string {
  return stale
    .flatMap((file) => file.drifted.map((block) => `${file.path} (${block})`))
    .join(", ");
}

function refused(kind: "sources-invalid" | "broken", words: string) {
  return kind === "sources-invalid"
    ? ({
        kind: "refused",
        causeCode: "DOMAIN_BLOCKS_SOURCES_INVALID",
        facts: {
          message: `Marked block sources are invalid: ${words}; nothing is rewritten. Repair: ${sourcesRepair}`,
          data: null,
          effects: noEffects,
        },
      } as const)
    : ({
        kind: "refused",
        causeCode: "DOMAIN_BLOCKS_BROKEN",
        facts: {
          message: `Broken Marked block: ${words}; nothing is rewritten while it stays broken. Repair: ${brokenRepair}`,
          data: null,
          effects: noEffects,
        },
      } as const);
}
