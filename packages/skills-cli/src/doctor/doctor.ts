import { accessSync, constants, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const DOCTOR_AGENTS = ["claude-code"] as const;

export const doctorInput = {
  arguments: [],
  constraints: [],
  deadlineSupported: false,
  additionalArguments: false,
  additionalOptions: false,
  options: [
    {
      name: "--home",
      aliases: [],
      summary:
        "Home directory whose agent installs to check (defaults to the current user's home directory).",
      required: false,
      repeatable: false,
      value: {
        kind: "string",
        minLength: 1,
        maxLength: 4096,
        choices: null,
        pattern: null,
      },
    },
    {
      name: "--agent",
      aliases: [],
      summary: "Check one agent only (default: every supported agent).",
      required: false,
      repeatable: false,
      value: {
        kind: "string",
        minLength: 1,
        maxLength: 64,
        choices: DOCTOR_AGENTS,
        pattern: null,
      },
    },
    {
      name: "--root",
      aliases: [],
      summary:
        "Repository whose .fallow cache size to check (defaults to this repository).",
      required: false,
      repeatable: false,
      value: {
        kind: "string",
        minLength: 1,
        maxLength: 4096,
        choices: null,
        pattern: null,
      },
    },
  ],
} as const;

type DoctorAgent = (typeof DOCTOR_AGENTS)[number];

type AgentHome = {
  readonly agent: DoctorAgent;
  readonly pluginKey: string;
  readonly installCommand: string;
  readonly installRecord: (home: string) => string;
};

type AgentFinding = {
  readonly agent: DoctorAgent;
  readonly skillFile: string | null;
  readonly installCommand: string;
};

export type DoctorReport = {
  readonly home: string;
  readonly findings: readonly AgentFinding[];
};

const vendoredSkill = join("skills", "turborepo", "SKILL.md");

const agentHomes: readonly AgentHome[] = [
  {
    agent: "claude-code",
    pluginKey: "nathanvale-skills-vendored@nathanvale-vendored",
    installCommand:
      "claude plugin marketplace add nathanvale/skills-vendored && claude plugin install nathanvale-skills-vendored@nathanvale-vendored",
    installRecord: (home) =>
      join(home, ".claude", "plugins", "installed_plugins.json"),
  },
];

function own(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

function readable(path: string): boolean {
  try {
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function installedSkillFile(home: string, agentHome: AgentHome): string | null {
  const installs = own(
    own(readJson(agentHome.installRecord(home)), "plugins"),
    agentHome.pluginKey,
  );
  if (!Array.isArray(installs)) return null;
  const files: readonly unknown[] = installs;
  for (const install of files) {
    const installPath = own(install, "installPath");
    if (typeof installPath !== "string") continue;
    const skillFile = join(installPath, vendoredSkill);
    if (readable(skillFile)) return skillFile;
  }
  return null;
}

export function inspectTurborepoSkill(
  home: string | undefined,
  agent: string | undefined,
): DoctorReport {
  const scanned = home ?? homedir();
  return {
    home: scanned,
    findings: agentHomes
      .filter((entry) => agent === undefined || entry.agent === agent)
      .map((entry) => ({
        agent: entry.agent,
        skillFile: installedSkillFile(scanned, entry),
        installCommand: entry.installCommand,
      })),
  };
}

const agentSessionMarkers = [
  "CLAUDECODE",
  "AI_AGENT",
  "CODEX_SANDBOX",
  "CODEX_THREAD_ID",
  "GEMINI_CLI",
  "CURSOR_AGENT",
  "COPILOT_CLI",
] as const;

const agentEnvRepair = "export AGENT=1 NO_COLOR=1 in this agent's environment";

type AgentEnvWarning = {
  readonly check: "agent-env";
  readonly agentMarkers: readonly string[];
  readonly missing: readonly string[];
  readonly repair: string;
};

export function agentEnvWarning(
  environment: Readonly<Record<string, string | undefined>>,
): AgentEnvWarning | null {
  const agentMarkers = agentSessionMarkers.filter((name) => {
    const value = environment[name];
    return value !== undefined && value !== "";
  });
  if (agentMarkers.length === 0) return null;
  const missing = (["AGENT", "NO_COLOR"] as const).filter(
    (name) => environment[name] !== "1",
  );
  return missing.length === 0
    ? null
    : { check: "agent-env", agentMarkers, missing, repair: agentEnvRepair };
}

export function agentEnvWords(warning: AgentEnvWarning | null): string {
  if (warning === null) return "";
  return ` Warning [agent-env]: this agent session (${warning.agentMarkers.join(", ")}) is missing ${warning.missing.map((name) => `${name}=1`).join(" and ")}. Repair: ${warning.repair}.`;
}
