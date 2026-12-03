import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkoutRoot } from "../shared/programs.ts";
import { noEffects } from "../shared/repository-causes.ts";
import {
  ownValue,
  readJsonFile,
  workspacePackages,
} from "../shared/workspace.ts";
import { blockPlace, withBlock } from "../shared/marked-block.ts";
import type { PackageFacts } from "./rules.ts";
import {
  dependencySplit,
  mergedTaskSettings,
  packageFactsBlockName,
  renderBlock,
} from "./rules.ts";

export type AgentsFile = {
  readonly path: string;
  readonly current: string;
  readonly wanted: string;
  readonly broken: string | null;
  readonly hadBlock: boolean;
};

function scriptOf(manifest: unknown, name: string): string | null {
  const script = ownValue(ownValue(manifest, "scripts"), name);
  return typeof script === "string" ? script : null;
}

function packageTasks(root: string, folder: string): unknown {
  const file = join(root, folder, "turbo.json");
  return existsSync(file) ? ownValue(readJsonFile(file), "tasks") : undefined;
}

function agentsFiles(root: string): AgentsFile[] {
  const rootTasks = ownValue(readJsonFile(join(root, "turbo.json")), "tasks");
  return workspacePackages(root)
    .filter(
      ({ folder }) =>
        folder !== "." && existsSync(join(root, folder, "AGENTS.md")),
    )
    .map(({ folder, name, manifest }) => {
      const dependencies = dependencySplit(manifest);
      const facts: PackageFacts = {
        name,
        path: folder,
        build: scriptOf(manifest, "build"),
        test: scriptOf(manifest, "test"),
        workspaceDependencies: dependencies.workspace,
        externalDependencies: dependencies.external,
        tasks: mergedTaskSettings(name, rootTasks, packageTasks(root, folder)),
      };
      const path = join(folder, "AGENTS.md");
      if (!lstatSync(join(root, path)).isFile())
        return {
          path,
          current: "",
          wanted: "",
          broken: "is a symlink or not a regular file",
          hadBlock: false,
        };
      const current = readFileSync(join(root, path), "utf8");
      const place = blockPlace(current, packageFactsBlockName);
      return {
        path,
        current,
        wanted: withBlock(current, place, renderBlock(facts)),
        broken: place.kind === "broken" ? place.reason : null,
        hadBlock: place.kind === "one",
      };
    });
}

function brokenWords(files: readonly AgentsFile[]): string {
  return files
    .flatMap((file) =>
      file.broken === null ? [] : [`${file.path} (${file.broken})`],
    )
    .join(", ");
}

export const brokenRepair =
  "edit the named AGENTS.md by hand so it is a regular file holding exactly one BEGIN marker line followed by one END marker line (or neither), then run bun run agents:sync.";

type AgentsPlan =
  | { readonly kind: "broken"; readonly words: string }
  | {
      readonly kind: "planned";
      readonly root: string;
      readonly files: readonly AgentsFile[];
      readonly stale: readonly AgentsFile[];
    };

export function agentsPlan(rootOption: string | undefined): AgentsPlan {
  const root = resolve(rootOption ?? checkoutRoot);
  const files = agentsFiles(root);
  const words = brokenWords(files);
  if (words !== "") return { kind: "broken", words };
  return {
    kind: "planned",
    root,
    files,
    stale: files.filter((file) => file.current !== file.wanted),
  };
}

export function brokenFacts(words: string) {
  return {
    message: `Broken package-facts markers: ${words}; nothing is rewritten while they stay broken. Repair: ${brokenRepair}`,
    data: null,
    effects: noEffects,
  } as const;
}
