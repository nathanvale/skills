const severeLevels = ["critical", "high"] as const;

type SevereLevel = (typeof severeLevels)[number];

type SevereAdvisory = {
  readonly packageName: string;
  readonly severity: SevereLevel;
  readonly vulnerableVersions: readonly string[];
  readonly advisoryUrls: readonly string[];
};

export type AuditReport =
  | { readonly kind: "read"; readonly advisories: readonly SevereAdvisory[] }
  | { readonly kind: "unread"; readonly cause: string };

export type ProgramOutput = {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
};

type WhyNode = {
  readonly name: string;
  readonly version: string | null;
  readonly dependents: WhyNode[];
};

export type WhyTree = WhyNode;

export type DependencyAdvisoryFinding =
  | {
      readonly kind: "advisory";
      readonly packageName: string;
      readonly versions: readonly string[];
      readonly severity: SevereLevel;
      readonly directDependency: boolean;
      readonly bringsIn: readonly string[];
      readonly advisoryUrls: readonly string[];
      readonly message: string;
    }
  | {
      readonly kind: "audit-unavailable";
      readonly cause: string;
      readonly message: string;
    };

const tag = "[dependency-advisory]";

function field(record: unknown, key: string): unknown {
  const value: unknown =
    typeof record === "object" && record !== null && Object.hasOwn(record, key)
      ? Reflect.get(record, key)
      : undefined;
  return value;
}

function severeLevel(value: unknown): SevereLevel | undefined {
  return severeLevels.find((level) => level === value);
}

function firstLine(text: string): string | undefined {
  return text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function severeAdvisory(
  packageName: string,
  entries: unknown,
): SevereAdvisory | undefined {
  if (!Array.isArray(entries)) return undefined;
  const severe = Array.from(entries, (entry: unknown) => ({
    severity: severeLevel(field(entry, "severity")),
    range: field(entry, "vulnerable_versions"),
    url: field(entry, "url"),
  })).filter((entry) => entry.severity !== undefined);
  if (severe.length === 0) return undefined;
  return {
    packageName,
    severity: severe.some((entry) => entry.severity === "critical")
      ? "critical"
      : "high",
    vulnerableVersions: severe.flatMap((entry) =>
      typeof entry.range === "string" ? [entry.range] : [],
    ),
    advisoryUrls: severe.flatMap((entry) =>
      typeof entry.url === "string" ? [entry.url] : [],
    ),
  };
}

function codeUnitOrder(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function readAuditReport(output: ProgramOutput): AuditReport {
  const json = parsedJson(output.stdout.trim());
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    const printed = firstLine(output.stdout);
    return {
      kind: "unread",
      cause:
        firstLine(output.stderr) ??
        (printed === undefined
          ? `bun audit exited with ${String(output.exitCode)} and printed nothing`
          : `its output is not a JSON report (${printed})`),
    };
  }
  const advisories = Object.keys(json)
    .flatMap((name) => severeAdvisory(name, field(json, name)) ?? [])
    .sort(
      (left, right) =>
        severeLevels.indexOf(left.severity) -
          severeLevels.indexOf(right.severity) ||
        codeUnitOrder(left.packageName, right.packageName),
    );
  return { kind: "read", advisories };
}

const whyLine = /^((?:[│ ] {2})*)[├└]─ (.*)$/u;

function whyNode(label: string): WhyNode | undefined {
  if (label.startsWith("*")) return undefined;
  const head = label.replace(/ \(requires .*\)$/u, "").trim();
  const spec = head.split(" ").at(-1) ?? "";
  const at = spec.indexOf("@", 1);
  return at === -1
    ? { name: spec, version: null, dependents: [] }
    : {
        name: spec.slice(0, at),
        version: spec.slice(at + 1),
        dependents: [],
      };
}

export function readWhyTrees(text: string): readonly WhyTree[] {
  const trees: WhyTree[] = [];
  const open: WhyNode[] = [];
  for (const line of text.split("\n")) {
    const branch = whyLine.exec(line.replace(/^ {2}/u, ""));
    if (branch === null) {
      const top = line.trim().length > 0 ? whyNode(line.trim()) : undefined;
      if (top !== undefined && !line.startsWith(" ")) {
        trees.push(top);
        open.splice(0, open.length, top);
      }
      continue;
    }
    const depth = (branch[1] ?? "").length / 3 + 1;
    const parent = open[depth - 1];
    const node = whyNode(branch[2] ?? "");
    if (parent === undefined || node === undefined) continue;
    parent.dependents.push(node);
    open.splice(depth, open.length - depth, node);
  }
  return trees;
}

function isProject(node: WhyNode): boolean {
  return node.version === null || node.version === "workspace";
}

function bringingIn(tree: WhyTree): readonly WhyNode[] {
  let level: readonly WhyNode[] = [tree];
  const seen = new Set<WhyNode>();
  while (level.length > 0) {
    const direct = level.filter((node) => node.dependents.some(isProject));
    if (direct.length > 0) return direct;
    for (const node of level) seen.add(node);
    level = level
      .flatMap((node) => node.dependents)
      .filter((node) => !isProject(node) && !seen.has(node));
  }
  return [];
}

function listed(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

function vulnerable(tree: WhyTree, ranges: readonly string[]): boolean {
  return (
    tree.version !== null &&
    ranges.some((range) => {
      try {
        return Bun.semver.satisfies(tree.version ?? "", range);
      } catch {
        return false;
      }
    })
  );
}

function advisoryFinding(
  advisory: SevereAdvisory,
  installed: readonly WhyTree[],
): DependencyAdvisoryFinding {
  const matching = installed.filter((tree) =>
    vulnerable(tree, advisory.vulnerableVersions),
  );
  const trees = matching.length > 0 ? matching : installed;
  const versions = [...new Set(trees.flatMap((tree) => tree.version ?? []))];
  const bringers = trees.map(bringingIn);
  const directDependency = trees.some((tree, index) =>
    (bringers[index] ?? []).includes(tree),
  );
  const bringsIn = [
    ...new Set(
      bringers
        .flat()
        .flatMap((node) =>
          node.name === advisory.packageName ? [] : [node.name],
        ),
    ),
  ];
  const name = advisory.packageName;
  const subject = `${tag} ${[name, ...(versions.length > 0 ? [versions.join(", ")] : [])].join(" ")} (${advisory.severity})`;
  const message = directDependency
    ? `${subject} is a direct dependency${bringsIn.length > 0 ? ` and also comes in through ${listed(bringsIn)}` : ""}. Repair: update ${listed([name, ...bringsIn])} to a patched version.`
    : bringsIn.length > 0
      ? `${subject} comes in through ${listed(bringsIn)}. Repair: update ${listed(bringsIn)}, or override ${name} to a patched version.`
      : `${subject} is installed, but bun why names no direct dependency that brings it in. Repair: run bun why ${name}, then update the dependency it names.`;
  return {
    kind: "advisory",
    packageName: name,
    versions,
    severity: advisory.severity,
    directDependency,
    bringsIn,
    advisoryUrls: advisory.advisoryUrls,
    message,
  };
}

export function severePackages(report: AuditReport): readonly string[] {
  return report.kind === "read"
    ? report.advisories.map((advisory) => advisory.packageName)
    : [];
}

export function dependencyAdvisoryFindings(
  report: AuditReport,
  installed: Readonly<Record<string, readonly WhyTree[]>>,
): readonly DependencyAdvisoryFinding[] {
  if (report.kind === "unread")
    return [
      {
        kind: "audit-unavailable",
        cause: report.cause,
        message: `${tag} bun audit could not run: ${report.cause}. Repair: check the connection to the npm registry, then run bun run doctor again.`,
      },
    ];
  return report.advisories.map((advisory) => {
    const trees = Object.hasOwn(installed, advisory.packageName)
      ? installed[advisory.packageName]
      : undefined;
    return advisoryFinding(advisory, trees ?? []);
  });
}
