import { expect, test } from "bun:test";
import { join } from "node:path";
import { repositoryRoot } from "@repo/test-support";

const root = repositoryRoot();
const eslint = join(root, "node_modules", ".bin", "eslint");

function lintScript(name: string, text: string): string[] {
  const ran = Bun.spawnSync(
    [
      eslint,
      "--format",
      "json",
      "--stdin",
      "--stdin-filename",
      `scripts/${name}`,
    ],
    {
      cwd: root,
      stdin: new TextEncoder().encode(text),
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const report: unknown = JSON.parse(ran.stdout.toString());
  if (!Array.isArray(report))
    throw new Error(`eslint printed no report: ${ran.stderr.toString()}`);
  const listed: readonly unknown[] = report;
  return listed.flatMap((file) => {
    const messages: unknown = Reflect.get(Object(file), "messages");
    if (!Array.isArray(messages)) return [];
    const each: readonly unknown[] = messages;
    return each.map((message) =>
      String(Reflect.get(Object(message), "ruleId")),
    );
  });
}

test("a planted process.exit(1) in scripts/ fails lint with scripts-are-glue", () => {
  expect(lintScript("planted-exit.mjs", "process.exit(1);\n")).toContain(
    "repository/scripts-are-glue",
  );
});

test("a throw, a branch and a function in scripts/ each fail lint", () => {
  for (const text of [
    'throw new Error("no");\n',
    "if (process.argv.length > 2) console.info(1);\n",
    "const run = () => 1;\nrun();\n",
  ])
    expect(lintScript("planted-logic.mjs", text)).toContain(
      "repository/scripts-are-glue",
    );
});

test("a one-line import of the skills CLI passes the rule", () => {
  expect(
    lintScript(
      "planted-glue.mjs",
      'import "../packages/skills-cli/src/cli.ts";\n',
    ),
  ).not.toContain("repository/scripts-are-glue");
});

test("glue longer than 20 lines fails lint", () => {
  const text = `${Array.from({ length: 21 }, (_, line) => `import "./glue-${String(line)}.mjs";`).join("\n")}\n`;
  expect(lintScript("planted-long.mjs", text)).toContain(
    "repository/scripts-are-glue",
  );
});
