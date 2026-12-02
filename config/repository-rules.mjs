import { readdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const entrySourceFiles = new Set(["cli.ts", "commands.ts"]);
const skillsCliSource = resolve(
  import.meta.dirname,
  "../packages/skills-cli/src",
);

export default {
  rules: {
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
