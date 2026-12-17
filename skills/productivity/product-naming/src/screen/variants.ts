import { command } from "agent-cli-kernel";
import type { commonCauses } from "agent-cli-kernel";
import { parseCandidateName } from "./brands.ts";
import type { CandidateName } from "./brands.ts";
import { isVisualLookalike } from "./distance.ts";
import { metaphoneKey } from "./metaphone.ts";
import {
  deduplicateCandidates,
  hygieneFlagsFor,
  similarNameVariants,
} from "./rules.ts";
import type { RawNameCandidate } from "./rules.ts";
import { buildVariantsStations } from "./stations.ts";

const OK_CAUSE = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;
const SCHEMA_VERSION = 1;
const NO_EFFECTS = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

const NAME_VALUE = {
  kind: "string",
  minLength: 2,
  maxLength: 64,
  choices: null,
  pattern: "^[^-].*",
} as const;

type KeyedCandidate = {
  readonly name: CandidateName;
  readonly key: string;
};

function collectInlineNames(
  names: readonly string[] | undefined,
): readonly RawNameCandidate[] {
  if (names === undefined) return [];
  const entries: RawNameCandidate[] = [];
  for (const name of names) {
    entries.push({ name, territory: "default" });
  }
  return entries;
}

function findPhoneticCollisions(options: {
  readonly subject: KeyedCandidate;
  readonly peers: readonly KeyedCandidate[];
  readonly selfMatch: "exclude" | "include";
}): readonly string[] {
  if (options.subject.key.length === 0) return [];
  const matches: string[] = [];
  for (const peer of options.peers) {
    if (
      options.selfMatch === "exclude" &&
      peer.name.value === options.subject.name.value
    ) {
      continue;
    }
    if (peer.key === options.subject.key) {
      matches.push(peer.name.value);
    }
  }
  return matches;
}

function findLookalikeCollisions(options: {
  readonly subject: CandidateName;
  readonly peers: readonly KeyedCandidate[];
  readonly selfMatch: "exclude" | "include";
}): readonly string[] {
  const matches: string[] = [];
  for (const peer of options.peers) {
    const identicalMatch =
      options.selfMatch === "include" &&
      peer.name.value === options.subject.value;
    if (
      identicalMatch ||
      isVisualLookalike(options.subject.value, peer.name.value)
    ) {
      matches.push(peer.name.value);
    }
  }
  return matches;
}

function makeVariantsCommand() {
  return command({
    identity: "product-naming.variants",
    route: ["variants"],
    summary:
      "Compute similar-name variants, CarPlay hygiene flags, Metaphone phonetic collisions, and Damerau-Levenshtein lookalikes offline.",
    input: {
      arguments: [],
      constraints: [],
      deadlineSupported: false,
      additionalArguments: false,
      additionalOptions: false,
      options: [
        {
          name: "--name",
          aliases: [],
          summary: "Name candidate to inspect (repeatable).",
          required: false,
          repeatable: true,
          value: NAME_VALUE,
        },
        {
          name: "--sibling",
          aliases: [],
          summary:
            "Existing sibling product name to test phonetic and visual cohesion against (repeatable).",
          required: false,
          repeatable: true,
          value: NAME_VALUE,
        },
      ],
    },
    capabilities: {},
    stations: buildVariantsStations(),
    run: (input, context) => {
      const candidates = deduplicateCandidates(
        collectInlineNames(input["--name"]),
      );
      if (candidates.length === 0) {
        return context.result(
          {
            commandIdentity: "product-naming.variants",
            causeCode: "DOMAIN_PRODUCT_NAMING_NO_CANDIDATES",
          },
          {
            message:
              "Refused: provide at least one valid lowercase candidate via --name.",
            data: null,
            effects: NO_EFFECTS,
          },
        );
      }
      const siblings: KeyedCandidate[] = [];
      for (const rawSibling of input["--sibling"] ?? []) {
        const parsed = parseCandidateName(rawSibling);
        if (parsed !== null) {
          siblings.push({ name: parsed, key: metaphoneKey(parsed.value) });
        }
      }
      const candidateKeys: readonly KeyedCandidate[] = candidates.map(
        (entry) => ({
          name: entry.name,
          key: metaphoneKey(entry.name.value),
        }),
      );
      const items = candidateKeys.map((entry) => ({
        name: entry.name.value,
        length: entry.name.value.length,
        metaphone: entry.key,
        hygieneFlags: hygieneFlagsFor(entry.name.value),
        similarNameVariants: similarNameVariants(entry.name),
        phoneticPeerCollisions: findPhoneticCollisions({
          subject: entry,
          peers: candidateKeys,
          selfMatch: "exclude",
        }),
        phoneticSiblingCollisions: findPhoneticCollisions({
          subject: entry,
          peers: siblings,
          selfMatch: "include",
        }),
        lookalikePeerCollisions: findLookalikeCollisions({
          subject: entry.name,
          peers: candidateKeys,
          selfMatch: "exclude",
        }),
        lookalikeSiblingCollisions: findLookalikeCollisions({
          subject: entry.name,
          peers: siblings,
          selfMatch: "include",
        }),
      }));
      return context.result(
        {
          commandIdentity: "product-naming.variants",
          causeCode: OK_CAUSE,
        },
        {
          message: `Inspected ${String(items.length)} name candidates.`,
          data: {
            schemaVersion: SCHEMA_VERSION,
            items,
          },
          effects: NO_EFFECTS,
        },
      );
    },
  });
}

export function createVariantsCommand(): ReturnType<
  typeof makeVariantsCommand
> {
  return makeVariantsCommand();
}
