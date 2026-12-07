import { join } from "node:path";
import { baseEnv, envelopeOf, runCli } from "@repo/use-records/testing";

const cli = join(import.meta.dir, "..", "..", "dist", "cli.mjs");

type FolderView = {
  readonly skill: string;
  readonly status: string;
  readonly records?: number;
};

type OriginView = {
  readonly kind: string;
  readonly id?: string;
  readonly sha?: string;
};

type GroupRecordView = {
  readonly name: string;
  readonly origin: OriginView | null;
  readonly matchedSources?: readonly string[];
  readonly matchedRecords?: readonly string[];
};

type GroupView = {
  readonly signature: string;
  readonly origins: number;
  readonly records: readonly GroupRecordView[];
};

type RetroData = {
  readonly folders: readonly FolderView[];
  readonly patterns: readonly GroupView[];
  readonly candidates: readonly GroupView[];
  readonly unattributed: readonly GroupView[];
  readonly noneFindings: readonly {
    readonly name: string;
    readonly skill: string;
    readonly rule: string;
  }[];
  readonly usageBaseline: readonly {
    readonly skill: string;
    readonly rule: string;
    readonly used: number;
    readonly clean: number;
    readonly missed: number;
  }[];
  readonly orphans: {
    readonly reviews: readonly {
      readonly name: string;
      readonly reviewed: string;
    }[];
    readonly reviewFindings: readonly { readonly name: string }[];
    readonly fixFindings: readonly { readonly name: string }[];
  };
  readonly filesOpened: readonly {
    readonly record: string;
    readonly skill: string;
    readonly session: string | null;
    readonly source: string;
    readonly files: readonly string[];
  }[];
  readonly unknownRecords: readonly {
    readonly name: string;
    readonly kind: string;
  }[];
};

function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return Reflect.get(value, key);
}

function asString(value: unknown): string {
  if (typeof value !== "string")
    throw new Error(`Expected string, got ${typeof value}`);
  return value;
}

function asNumber(value: unknown): number {
  if (typeof value !== "number")
    throw new Error(`Expected number, got ${typeof value}`);
  return value;
}

function asArray(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error("Expected array");
  return value;
}

function asStringArray(value: unknown): readonly string[] {
  return asArray(value).map(asString);
}

function parseOrigin(value: unknown): OriginView | null {
  if (value === null || value === undefined) return null;
  const kind = asString(field(value, "kind"));
  const id = field(value, "id");
  const sha = field(value, "sha");
  return {
    kind,
    ...(typeof id === "string" ? { id } : {}),
    ...(typeof sha === "string" ? { sha } : {}),
  };
}

function parseGroup(value: unknown): GroupView {
  return {
    signature: asString(field(value, "signature")),
    origins: asNumber(field(value, "origins")),
    records: asArray(field(value, "records")).map((rec) => {
      const matchedSources = field(rec, "matchedSources");
      const matchedRecords = field(rec, "matchedRecords");
      return {
        name: asString(field(rec, "name")),
        origin: parseOrigin(field(rec, "origin")),
        ...(Array.isArray(matchedSources)
          ? { matchedSources: matchedSources.map(asString) }
          : {}),
        ...(Array.isArray(matchedRecords)
          ? { matchedRecords: matchedRecords.map(asString) }
          : {}),
      };
    }),
  };
}

function parseRetroData(raw: unknown): RetroData {
  const orphans = field(raw, "orphans");
  return {
    folders: asArray(field(raw, "folders")).map((item) => {
      const count = field(item, "records");
      return {
        skill: asString(field(item, "skill")),
        status: asString(field(item, "status")),
        ...(typeof count === "number" ? { records: count } : {}),
      };
    }),
    patterns: asArray(field(raw, "patterns")).map(parseGroup),
    candidates: asArray(field(raw, "candidates")).map(parseGroup),
    unattributed: asArray(field(raw, "unattributed")).map(parseGroup),
    noneFindings: asArray(field(raw, "noneFindings")).map((item) => ({
      name: asString(field(item, "name")),
      skill: asString(field(item, "skill")),
      rule: asString(field(item, "rule")),
    })),
    usageBaseline: asArray(field(raw, "usageBaseline")).map((item) => ({
      skill: asString(field(item, "skill")),
      rule: asString(field(item, "rule")),
      used: asNumber(field(item, "used")),
      clean: asNumber(field(item, "clean")),
      missed: asNumber(field(item, "missed")),
    })),
    orphans: {
      reviews: asArray(field(orphans, "reviews")).map((item) => ({
        name: asString(field(item, "name")),
        reviewed: asString(field(item, "reviewed")),
      })),
      reviewFindings: asArray(field(orphans, "reviewFindings")).map((item) => ({
        name: asString(field(item, "name")),
      })),
      fixFindings: asArray(field(orphans, "fixFindings")).map((item) => ({
        name: asString(field(item, "name")),
      })),
    },
    filesOpened: asArray(field(raw, "filesOpened")).map((item) => {
      const sess = field(item, "session");
      return {
        record: asString(field(item, "record")),
        skill: asString(field(item, "skill")),
        session: typeof sess === "string" ? sess : null,
        source: asString(field(item, "source")),
        files: asStringArray(field(item, "files")),
      };
    }),
    unknownRecords: asArray(field(raw, "unknownRecords")).map((item) => ({
      name: asString(field(item, "name")),
      kind: asString(field(item, "kind")),
    })),
  };
}

export function runList(
  state: string,
  extraArgs: readonly string[] = [],
  extraEnv: Readonly<Record<string, string>> = {},
): { readonly exitCode: number | null; readonly data: RetroData } {
  const ran = runCli(cli, ["pattern", "list", ...extraArgs, "--json"], {
    cwd: state,
    env: { ...baseEnv(state), ...extraEnv },
  });
  const envelope: unknown = envelopeOf(ran);
  const data = parseRetroData(field(field(envelope, "result"), "data"));
  return { exitCode: ran.exitCode, data };
}
