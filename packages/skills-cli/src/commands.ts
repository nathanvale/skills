import type { CauseTable, commonCauses } from "agent-cli-kernel";
import { command, contractFor, station } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { helloWorldCauses, helloWorldCommand } from "@repo/hello-world";
import {
  discoverSkills,
  repositoryRoot,
  validateSkillsRepository,
} from "./skills-catalog/skills-catalog.ts";
import {
  FLOATING_SKILL_REPAIR,
  inspectUserSkillFolders,
} from "./floating-skill/floating-skill.ts";
import {
  agentEnvWarning,
  agentEnvWords,
  doctorInput,
  inspectTurborepoSkill,
} from "./doctor/doctor.ts";
import { inspectFallowCache } from "./doctor/fallow-cache.ts";
import { bunRunner, inspectDependencyAdvisories } from "./doctor/bun-audit.ts";
import { bundlesCheckCommand } from "./bundles/check.ts";
import { changesetsGateCommand } from "./changesets/gate.ts";
import { recordedSizeCheckCommand } from "./recorded-size/check.ts";
import type { PathParser } from "./shared/programs.ts";
import { lateBoundPathParser } from "./shared/programs.ts";
import { repositoryCauses } from "./shared/repository-causes.ts";
import { skillsState, skillsStateHome } from "./shared/state.ts";
import { tasksRunCommand } from "./tasks/run.ts";
import { pendingCommand } from "./pending/pending.ts";
import { pruneCommand } from "./prune/prune.ts";
import { stopGateCommand } from "./stop-gate/stop-gate.ts";
import { agentsCheckCommand } from "./agents/check.ts";
import { agentsSyncCommand } from "./agents/sync.ts";
import { blocksCheckCommand } from "./blocks/check.ts";
import { blocksSyncCommand } from "./blocks/sync.ts";
import { setupCommand } from "./setup/setup.ts";
import { flakyTestsCommand } from "./flaky-tests/flaky.ts";
import { flakyTestsRecordCommand } from "./flaky-tests/record.ts";

const causes = {
  ...repositoryCauses,
  ...helloWorldCauses,
  DOMAIN_SKILLS_INVALID: {
    outcome: "refused",
    transactionState: "unchanged",
    failureClass: "domain",
    exitCode: 3,
    retryable: false,
    guidance: "next",
  },
  DOMAIN_TURBOREPO_SKILL_MISSING: {
    outcome: "refused",
    transactionState: "unchanged",
    failureClass: "domain",
    exitCode: 3,
    retryable: false,
    guidance: "next",
  },
  DOMAIN_FLOATING_SKILLS: {
    outcome: "refused",
    transactionState: "unchanged",
    failureClass: "domain",
    exitCode: 3,
    retryable: false,
    guidance: "next",
  },
} as const satisfies CauseTable;

const noInput = {
  arguments: [],
  options: [],
  constraints: [],
  deadlineSupported: false,
  additionalArguments: false,
  additionalOptions: false,
} as const;

const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

const stationWords = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;

const succeeded = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;

const status = command({
  identity: "skills.status",
  route: ["status"],
  summary: "Report that this command-line tool runs.",
  input: noInput,
  capabilities: {},
  run: (_input, context) =>
    context.result(
      {
        commandIdentity: "skills.status",
        causeCode: succeeded,
      },
      {
        message: "The command-line tool runs.",
        data: { ready: true },
        effects: noEffects,
      },
    ),
});

const list = command({
  identity: "skills.list",
  route: ["list"],
  summary:
    "List every skill in this repository with bucket and portable CLI info.",
  input: {
    ...noInput,
    options: [
      {
        name: "--promoted-only",
        aliases: [],
        summary: "Show only skills shipped in the plugin manifests.",
        required: false,
        repeatable: false,
        value: null,
      },
    ],
  },
  capabilities: {},
  run: (input, context) => {
    const all = discoverSkills();
    const skills =
      input["--promoted-only"] === true
        ? all.filter((entry) => entry.promoted)
        : all;
    return context.result(
      {
        commandIdentity: "skills.list",
        causeCode: succeeded,
      },
      {
        message: `${String(skills.length)} skills found.`,
        data: { skills },
        effects: noEffects,
      },
    );
  },
});

const validate = command({
  identity: "skills.validate",
  route: ["validate"],
  summary: "Validate SKILL.md frontmatter and plugin manifest parity.",
  input: noInput,
  capabilities: {},
  stations: [
    station(causes, {
      ...stationWords,
      commandIdentity: "skills.validate",
      causeCode: succeeded,
      trigger: "Every skill frontmatter and plugin manifest is in sync.",
      guidance: { next: { kind: "done" } },
      repairAction: null,
      independentObservable:
        "Zero validation issues across skills and manifests.",
    }),
    station(causes, {
      ...stationWords,
      commandIdentity: "skills.validate",
      causeCode: "DOMAIN_SKILLS_INVALID",
      trigger: "One or more skills or plugin manifests failed validation.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Repair the reported SKILL.md frontmatter or plugin manifest mismatch, then run validate again.",
        },
      },
      repairAction:
        "Fix the reported SKILL.md frontmatter or sync plugin.json and .claude-plugin/plugin.json.",
      independentObservable: "Validation issues list is non-empty.",
    }),
  ],
  run: (_input, context) => {
    const report = validateSkillsRepository();
    if (!report.valid) {
      return context.result(
        {
          commandIdentity: "skills.validate",
          causeCode: "DOMAIN_SKILLS_INVALID",
        },
        {
          message: `${String(report.issues.length)} validation issue(s): ${report.issues.join("; ")}`,
          data: null,
          effects: noEffects,
        },
      );
    }
    return context.result(
      {
        commandIdentity: "skills.validate",
        causeCode: succeeded,
      },
      {
        message: `Validated ${String(report.skillCount)} skills (${String(report.promotedCount)} promoted).`,
        data: report,
        effects: noEffects,
      },
    );
  },
});

const FLOATING_SKILL_PREVIEW_LIMIT = 5;

const floatingSkillInput = {
  ...noInput,
  options: [
    {
      name: "--home",
      aliases: [],
      summary:
        "Home directory to scan (defaults to the current user's home directory).",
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

const floatingSkillCheck = command({
  identity: "skills.floating-skill.check",
  route: ["floating-skill", "check"],
  summary:
    "Check user-level skill folders for floating skills (agent-engineering ADR 0003); run floating-skill list for the full list.",
  input: floatingSkillInput,
  capabilities: {},
  stations: [
    station(causes, {
      ...stationWords,
      commandIdentity: "skills.floating-skill.check",
      causeCode: succeeded,
      trigger:
        "No floating SKILL.md files exist in the scanned user-level skill folders.",
      guidance: { next: { kind: "done" } },
      repairAction: null,
      independentObservable:
        "Zero floating skills across the checked user-level folders.",
    }),
    station(causes, {
      ...stationWords,
      commandIdentity: "skills.floating-skill.check",
      causeCode: "DOMAIN_FLOATING_SKILLS",
      trigger:
        "One or more SKILL.md files sit in a scanned user-level skill folder outside a plugin or repository.",
      guidance: {
        next: {
          kind: "command",
          command: "skills.floating-skill.list",
          args: [],
        },
      },
      repairAction: `Run \`skills floating-skill list\` for the full list, then ${FLOATING_SKILL_REPAIR}`,
      independentObservable:
        "At least one SKILL.md was found in a scanned user-level skill folder.",
    }),
  ],
  run: (input, context) => {
    const report = inspectUserSkillFolders(input["--home"]);
    if (report.findings.length > 0) {
      const preview = report.findings
        .slice(0, FLOATING_SKILL_PREVIEW_LIMIT)
        .map((finding) =>
          finding.symlinkTarget === null
            ? finding.path
            : `${finding.path} -> ${finding.symlinkTarget}`,
        )
        .join(", ");
      const remaining = report.findings.length - FLOATING_SKILL_PREVIEW_LIMIT;
      const more = remaining > 0 ? `, and ${String(remaining)} more` : "";
      return context.result(
        {
          commandIdentity: "skills.floating-skill.check",
          causeCode: "DOMAIN_FLOATING_SKILLS",
        },
        {
          message: `[floating-skill] ${String(report.findings.length)} floating skill(s) found: ${preview}${more}; run \`skills floating-skill list\` for the full list. Repair: ${FLOATING_SKILL_REPAIR}`,
          data: null,
          effects: noEffects,
        },
      );
    }
    return context.result(
      {
        commandIdentity: "skills.floating-skill.check",
        causeCode: succeeded,
      },
      {
        message: `No floating skills found across ${String(report.checkedFolders.length)} user-level folders.`,
        data: report,
        effects: noEffects,
      },
    );
  },
});

const floatingSkillList = command({
  identity: "skills.floating-skill.list",
  route: ["floating-skill", "list"],
  summary:
    "Return the full floating-skill report for user-level skill folders as typed data.",
  input: floatingSkillInput,
  capabilities: {},
  run: (input, context) => {
    const report = inspectUserSkillFolders(input["--home"]);
    const message =
      report.findings.length === 0
        ? `No floating skills found across ${String(report.checkedFolders.length)} user-level folders.`
        : `${String(report.findings.length)} floating skill(s) found across ${String(report.checkedFolders.length)} user-level folders.`;
    return context.result(
      {
        commandIdentity: "skills.floating-skill.list",
        causeCode: succeeded,
      },
      {
        message,
        data: report,
        effects: noEffects,
      },
    );
  },
});

const slowLintRoute =
  "Lint is slow? Run TIMING=1 bunx eslint . (or --stats -f json) and time rules one at a time: the first type-aware rule always looks slowest.";

const turborepoSkillRepair =
  "run the commands the message names for that agent, then run bun run doctor again.";

type Environment = Readonly<Record<string, string | undefined>>;

const doctor = (environment: Environment, parsePath: PathParser) =>
  command({
    identity: "skills.doctor",
    route: ["doctor"],
    summary:
      "Check that each supported agent has the vendored turborepo skill installed (Claude Code first), warn about high or critical dependency advisories, and warn when the .fallow cache is large.",
    input: doctorInput,
    capabilities: { programs: true },
    stations: [
      station(causes, {
        ...stationWords,
        commandIdentity: "skills.doctor",
        causeCode: succeeded,
        trigger:
          "Every checked agent has a readable turborepo SKILL.md from the nathanvale-skills-vendored plugin.",
        guidance: { next: { kind: "done" } },
        repairAction: null,
        independentObservable:
          "Each checked agent's install record names a folder holding skills/turborepo/SKILL.md.",
      }),
      station(causes, {
        ...stationWords,
        commandIdentity: "skills.doctor",
        causeCode: "DOMAIN_TURBOREPO_SKILL_MISSING",
        trigger:
          "A checked agent has no readable turborepo SKILL.md from the nathanvale-skills-vendored plugin.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Add the nathanvale-vendored marketplace and install the vendored plugin with the commands in the message, then run bun run doctor again.",
          },
        },
        repairAction: `Add the nathanvale-vendored marketplace (nathanvale/skills-vendored) and install nathanvale-skills-vendored for each named agent: ${turborepoSkillRepair}`,
        independentObservable:
          "At least one checked agent's install record names no readable skills/turborepo/SKILL.md.",
      }),
    ],
    run: async (input, context) => {
      const report = inspectTurborepoSkill(input["--home"], input["--agent"]);
      const warning = agentEnvWarning(environment);
      const dependencyAdvisories = await inspectDependencyAdvisories(
        bunRunner(context.programs, parsePath(process.execPath)),
        repositoryRoot(),
      );
      const fallowCache = inspectFallowCache(input["--root"]);
      const withAdvisories = (message: string) =>
        [
          message,
          ...dependencyAdvisories.findings.map((finding) => finding.message),
          ...(fallowCache.warning === null ? [] : [fallowCache.warning]),
        ].join("; ");
      const missing = report.findings.filter(
        (finding) => finding.skillFile === null,
      );
      if (missing.length > 0)
        return context.result(
          {
            commandIdentity: "skills.doctor",
            causeCode: "DOMAIN_TURBOREPO_SKILL_MISSING",
          },
          {
            message: `${withAdvisories(
              missing
                .map(
                  (finding) =>
                    `[turborepo-skill] ${finding.agent} has no turborepo skill under ${report.home}. Repair: ${finding.installCommand}`,
                )
                .join("; "),
            )}${agentEnvWords(warning)}`,
            data: null,
            effects: noEffects,
          },
        );
      return context.result(
        { commandIdentity: "skills.doctor", causeCode: succeeded },
        {
          message: `${withAdvisories(
            `The turborepo skill is installed for ${report.findings.map((finding) => finding.agent).join(", ")}. ${slowLintRoute}`,
          )}${agentEnvWords(warning)}`,
          data: {
            ...report,
            dependencyAdvisories,
            fallowCache,
            warnings: warning === null ? [] : [warning],
          },
          effects: noEffects,
        },
      );
    },
  });

export function skillsContract(environment: Environment = process.env) {
  const pathBoundary = lateBoundPathParser();
  const home = skillsStateHome(environment);
  const state = skillsState(home);
  const contract = contractFor({
    cli: "skills",
    causes,
    commands: [
      status,
      list,
      validate,
      floatingSkillCheck,
      floatingSkillList,
      doctor(environment, pathBoundary.parse),
      setupCommand(pathBoundary.parse, environment),
      helloWorldCommand,
      bundlesCheckCommand(pathBoundary.parse),
      changesetsGateCommand(pathBoundary.parse),
      recordedSizeCheckCommand(pathBoundary.parse),
      tasksRunCommand(pathBoundary.parse),
      pruneCommand(state, pathBoundary.parse),
      stopGateCommand(state, home, pathBoundary.parse),
      agentsCheckCommand,
      agentsSyncCommand(state, pathBoundary.parse),
      blocksCheckCommand,
      blocksSyncCommand(state),
      flakyTestsCommand(pathBoundary.parse),
      flakyTestsRecordCommand(state, pathBoundary.parse),
      pendingCommand(state, home),
    ],
    state: state.descriptor,
    installedAddons: ["programs", "state"],
  });
  pathBoundary.bind(contract.boundary.path);
  return {
    contract,
    setup: {
      addons: { programs: programsAddon() },
      emergencyRecord: state.emergencyRecord,
    },
  };
}
