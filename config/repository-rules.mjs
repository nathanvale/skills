import { readdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const entrySourceFiles = new Set(["cli.ts", "commands.ts"]);
const skillsCliSource = resolve(
  import.meta.dirname,
  "../packages/skills-cli/src",
);

const scriptsGlueDocs =
  "https://github.com/nathanvale/skills/blob/main/config/rule-docs/scripts-are-glue.md";
const scriptsGlueRepair =
  "Repair: move the logic into a skills CLI command (packages/skills-cli/src/commands.ts), whose refusal carries its own repair, and call that command from here.";
const scriptsGlueMaxLines = 20;
const logicNodes = [
  "IfStatement",
  "ConditionalExpression",
  "SwitchStatement",
  "TryStatement",
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ClassDeclaration",
  "ClassExpression",
];

function isProcessMember(node, property) {
  return (
    node.type === "MemberExpression" &&
    node.object.type === "Identifier" &&
    node.object.name === "process" &&
    !node.computed &&
    node.property.type === "Identifier" &&
    node.property.name === property
  );
}

const scriptsAreGlue = {
  meta: {
    type: "problem",
    schema: [],
    docs: {
      description:
        "scripts/ holds only thin glue that calls skills CLI commands: no exit codes, no throw, no logic, at most 20 lines.",
      url: scriptsGlueDocs,
    },
    messages: {
      exit: `scripts/ is glue and never sets an exit code (process.{{member}}). ${scriptsGlueRepair}`,
      throw: `scripts/ is glue and never throws. ${scriptsGlueRepair}`,
      logic: `scripts/ is glue and holds no logic ({{kind}}). ${scriptsGlueRepair}`,
      length: `scripts/ glue is at most ${String(scriptsGlueMaxLines)} lines; this file has {{lines}}. ${scriptsGlueRepair}`,
    },
  },
  create(context) {
    const logic = Object.fromEntries(
      logicNodes.map((kind) => [
        kind,
        (node) => context.report({ node, messageId: "logic", data: { kind } }),
      ]),
    );
    return {
      ...logic,
      Program(node) {
        const all = context.sourceCode.lines;
        const lines = all.at(-1) === "" ? all.length - 1 : all.length;
        if (lines > scriptsGlueMaxLines)
          context.report({
            node,
            messageId: "length",
            data: { lines: String(lines) },
          });
      },
      ThrowStatement(node) {
        context.report({ node, messageId: "throw" });
      },
      MemberExpression(node) {
        for (const member of ["exit", "exitCode"])
          if (isProcessMember(node, member))
            context.report({ node, messageId: "exit", data: { member } });
      },
    };
  },
};

export default {
  rules: {
    "scripts-are-glue": scriptsAreGlue,
    "no-loose-source-with-subjects": {
      meta: {
        type: "problem",
        docs: {
          url: "https://github.com/nathanvale/skills/blob/main/config/rule-docs/no-loose-source-with-subjects.md",
        },
        schema: [],
        messages: {
          looseSource:
            "Source file {{name}} sits loose in packages/skills-cli/src/ alongside subject folders. Repair: move it into a subject folder (src/<subject>/) or src/shared/; only cli.ts and commands.ts stay at the src/ root once subject folders exist.",
        },
      },
      create(context) {
        const file = context.filename;
        if (file === "<input>" || file === "<text>") return {};
        const folder = dirname(file);
        if (resolve(folder) !== skillsCliSource) return {};
        const name = basename(file);
        if (entrySourceFiles.has(name)) return {};
        const hasSubjectFolder = readdirSync(folder, {
          withFileTypes: true,
        }).some((entry) => entry.isDirectory() && !entry.name.startsWith("."));
        if (!hasSubjectFolder) return {};
        return {
          Program(node) {
            context.report({ node, messageId: "looseSource", data: { name } });
          },
        };
      },
    },
  },
};
