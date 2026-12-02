import * as bunTest from "bun:test";
import { mock, onTestFinished } from "bun:test";

const heldConsoleMethods = ["log", "info", "debug"] as const;
type HeldConsoleMethod = (typeof heldConsoleMethods)[number];
type HeldConsoleCall = {
  readonly method: HeldConsoleMethod;
  readonly args: readonly unknown[];
};
type AnyFunction = (...args: unknown[]) => unknown;

const heldTestApiKeys = new Set<PropertyKey>([
  "each",
  "only",
  "skip",
  "todo",
  "if",
  "skipIf",
  "todoIf",
  "serial",
]);

const testConsole: Console = globalThis.console;
const realConsole: Record<HeldConsoleMethod, AnyFunction> = {
  log: testConsole.log.bind(testConsole),
  info: testConsole.info.bind(testConsole),
  debug: testConsole.debug.bind(testConsole),
};

const testApiTargets = new WeakMap<object, object>();

let heldCalls: HeldConsoleCall[] | undefined;

function replay(calls: readonly HeldConsoleCall[]): void {
  for (const call of calls) realConsole[call.method](...call.args);
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof Reflect.get(value, "then") === "function"
  );
}

function takesDoneCallback(body: AnyFunction, args: unknown[]): boolean {
  return (
    body.length > 0 &&
    body.length === args.length &&
    typeof args.at(-1) === "function"
  );
}

function heldTestBody(body: AnyFunction): AnyFunction {
  function heldBody(this: unknown, ...args: unknown[]): unknown {
    const calls: HeldConsoleCall[] = [];
    let passed = false;
    heldCalls = calls;
    onTestFinished(() => {
      if (heldCalls === calls) heldCalls = undefined;
      if (!passed) replay(calls);
    });
    if (takesDoneCallback(body, args)) {
      const done = args.at(-1) as AnyFunction;
      args[args.length - 1] = (error?: unknown) => {
        passed = error === undefined || error === null;
        return done(error);
      };
      return body.apply(this, args);
    }
    const result = body.apply(this, args);
    if (!isThenable(result)) {
      passed = true;
      return result;
    }
    return Promise.resolve(result).then((value) => {
      passed = true;
      return value;
    });
  }
  Object.defineProperty(heldBody, "length", { value: body.length });
  return heldBody;
}

function unwrappedReceiver(receiver: unknown): unknown {
  return typeof receiver === "function"
    ? (testApiTargets.get(receiver) ?? receiver)
    : receiver;
}

function heldTestApi<Api extends object>(api: Api): Api {
  const held = new Proxy(api, {
    apply(target, thisArgument, args: unknown[]) {
      const result: unknown = Reflect.apply(
        target as AnyFunction,
        unwrappedReceiver(thisArgument),
        args.map((arg) =>
          typeof arg === "function" ? heldTestBody(arg as AnyFunction) : arg,
        ),
      );
      return typeof result === "function" ? heldTestApi(result) : result;
    },
    get(target, key) {
      const value: unknown = Reflect.get(target, key);
      return heldTestApiKeys.has(key) && typeof value === "function"
        ? heldTestApi(value)
        : value;
    },
  });
  testApiTargets.set(held, api);
  return held;
}

export function holdPassingTestConsoleOutput(): void {
  for (const method of heldConsoleMethods)
    testConsole[method] = (...args: unknown[]) => {
      if (heldCalls === undefined) realConsole[method](...args);
      else heldCalls.push({ method, args });
    };
  const test = heldTestApi(bunTest.test);
  void mock.module("bun:test", () => ({ ...bunTest, test, it: test }));
}
