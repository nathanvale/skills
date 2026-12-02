export type TestOutcome = "passed" | "failed" | "skipped";

export type TestCaseRun = {
  readonly file: string;
  readonly name: string;
  readonly outcome: TestOutcome;
};

type OpenTestCase = {
  readonly file: string;
  readonly name: string;
  outcome: TestOutcome;
};

const tagPattern =
  /<(\/?)(testsuite|testcase|failure|error|skipped)\b((?:[^>"]|"[^"]*")*?)(\/?)>/g;
const attributePattern = /([\w:-]+)="([^"]*)"/g;
const entityPattern = /&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g;
const namedEntities = new Map([
  ["lt", "<"],
  ["gt", ">"],
  ["amp", "&"],
  ["quot", '"'],
  ["apos", "'"],
]);
const testNameSeparator = " > ";

function unescapeXml(text: string): string {
  return text.replace(entityPattern, (whole, entity: string) => {
    const named = namedEntities.get(entity);
    if (named !== undefined) return named;
    const code = entity.startsWith("#x")
      ? Number.parseInt(entity.slice(2), 16)
      : Number.parseInt(entity.slice(1), 10);
    return Number.isSafeInteger(code) ? String.fromCodePoint(code) : whole;
  });
}

function attributesOf(raw: string): ReadonlyMap<string, string> {
  return new Map(
    [...raw.matchAll(attributePattern)].map(([, name = "", value = ""]) => [
      name,
      unescapeXml(value),
    ]),
  );
}

type ReportReader = {
  readonly suites: string[];
  readonly runs: TestCaseRun[];
  open: OpenTestCase | undefined;
};

type Tag = {
  readonly closing: boolean;
  readonly selfClosing: boolean;
  readonly attributes: ReadonlyMap<string, string>;
};

function readSuite(reader: ReportReader, tag: Tag): void {
  if (tag.closing) reader.suites.pop();
  else if (!tag.selfClosing)
    reader.suites.push(tag.attributes.get("name") ?? "");
}

function readTestCase(reader: ReportReader, tag: Tag): void {
  if (tag.closing) {
    if (reader.open !== undefined) reader.runs.push({ ...reader.open });
    reader.open = undefined;
    return;
  }
  const run: OpenTestCase = {
    file: tag.attributes.get("file") ?? "",
    name: [...reader.suites.slice(1), tag.attributes.get("name") ?? ""].join(
      testNameSeparator,
    ),
    outcome: "passed",
  };
  if (tag.selfClosing) reader.runs.push(run);
  else reader.open = run;
}

export function junitTestRuns(xml: string): TestCaseRun[] {
  const reader: ReportReader = { suites: [], runs: [], open: undefined };
  for (const [, closing, name, raw = "", selfClosing] of xml.matchAll(
    tagPattern,
  )) {
    const tag = {
      closing: closing === "/",
      selfClosing: selfClosing === "/",
      attributes: attributesOf(raw),
    };
    if (name === "testsuite") readSuite(reader, tag);
    else if (name === "testcase") readTestCase(reader, tag);
    else if (reader.open !== undefined && !tag.closing)
      reader.open.outcome = name === "skipped" ? "skipped" : "failed";
  }
  return reader.runs;
}
