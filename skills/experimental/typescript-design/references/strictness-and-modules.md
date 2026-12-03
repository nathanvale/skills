# Strictness and Modules

Compiler options define what the type checker guarantees. Module rules keep
dependency graphs explicit and prevent runtime surprises.

## Strictness as a contract

- **Enable `"strict": true` as the baseline.** It turns on `strictNullChecks`,
  `noImplicitAny`, `strictFunctionTypes`, `strictBindCallApply`,
  `strictPropertyInitialization`, `noImplicitThis`, `alwaysStrict`, and
  `useUnknownInCatchVariables`. Without it, `null`, `undefined`, and implicit
  `any` leak silently through the codebase.
- **Enable `"noUncheckedIndexedAccess": true`.** Indexing an array or record
  (`items[0]`, `map[key]`) produces `T | undefined` instead of lying that the
  entry exists. This forces callers to handle missing elements explicitly.
- **Enable `"exactOptionalPropertyTypes": true`.** An optional field
  (`port?: number`) means the key may be absent, not that `{ port: undefined }`
  is valid. This catches bugs where `Object.keys` or serialization treats an
  explicit `undefined` differently from an omitted key.
- **Enable `"verbatimModuleSyntax": true`.** Type-only imports must use
  `import type` and value imports remain untouched in emitted JavaScript. This
  prevents bundlers and runtimes from dropping side-effect imports or emitting
  broken imports for erased types.
- **Enable `"noImplicitReturns": true` and `"noFallthroughCasesInSwitch": true`.**
  Every code path in a function must return explicitly, and switch cases cannot
  fall through by accident. Both eliminate silent `undefined` returns.
- **Enable `"noImplicitOverride": true`.** Subclass methods that override a base
  method must carry the `override` keyword, so renaming a base method fails at
  compile time instead of leaving dead code behind.
- **Enable `"noUncheckedSideEffectImports": true`.** Bare side-effect imports
  (`import "./setup"`) fail if the target file does not exist, preventing silent
  no-op imports after a rename.
- **Set `"moduleDetection": "force"`.** Every file is treated as an ECMAScript
  Module (ESM) even without `import` or `export`, preventing accidental global
  script scope collisions.

### Comparison with `agent-cli-kernel`

The `agent-cli-kernel` repository already enables a high-strictness baseline in
its `tsconfig.base.json`:

| Option | In `agent-cli-kernel` | Why it matters |
| --- | --- | --- |
| `strict` | Enabled | Core null, `any`, `this`, and `catch (unknown)` safety |
| `noUncheckedIndexedAccess` | Enabled | Indexed reads include `undefined` |
| `exactOptionalPropertyTypes` | Enabled | Distinguishes omitted keys from `undefined` values |
| `verbatimModuleSyntax` | Enabled | Forces explicit `import type` and predictable emit |
| `noImplicitReturns` | Enabled | Forbids accidental fall-off `undefined` returns |
| `noFallthroughCasesInSwitch` | Enabled | Catches missing `break` or `return` in `switch` |
| `noImplicitOverride` | Enabled | Protects subclass overrides when base classes change |
| `noUncheckedSideEffectImports` | Enabled | Catches missing side-effect import paths |
| `moduleDetection: "force"` | Enabled | Prevents script-mode global leakage |
| `module: "Preserve"` / `moduleResolution: "bundler"` | Enabled | Matches Bun and modern bundler resolution |
| `noEmit: true` / `allowImportingTsExtensions: true` | Enabled | Type-checks `.ts` source directly without emitting |

Options not set in `tsconfig.base.json` that you may consider in other
repositories:

- **`noPropertyAccessFromIndexSignature`**: forces bracket notation
  (`obj["key"]`) for index-signature properties so they stand out from declared
  fields.
- **`erasableSyntaxOnly`** (TypeScript 5.8+): rejects runtime-emitting
  TypeScript syntax (`enum`, parameter properties, `namespace` with values) when
  targeting native type-stripping runtimes such as Node.js.
- **`noUnusedLocals` / `noUnusedParameters`**: often left to the linter (ESLint
  or Biome) or dead-code tool (Fallow) so unused code does not block exploratory
  edits while still failing Continuous Integration (CI).

## Modules

- **Prefer named exports over default exports.** Named exports keep symbol names
  consistent across imports, improve refactoring and searchability, and make
  auto-imports unambiguous for both humans and agents.

```ts
export function parsePort(raw: string): number {
  return Number.parseInt(raw, 10);
}
```

- **Use `import type` for types and inline `type` for mixed imports.** This
  satisfies `verbatimModuleSyntax`, makes runtime dependencies obvious at the
  top of the file, and prevents circular runtime imports when two modules only
  share types.

```ts
import type { CommandResult } from "./result.ts";
import { createClock, type Clock } from "./clock.ts";
```

- **Keep one owner per constant, type, and helper.** Duplicating a schema,
  error code, or helper across two modules lets them drift silently. Export it
  from the single module that owns the concept and import it everywhere else.
- **Avoid barrel files (`index.ts` re-exporting a folder) inside an application.**
  Barrels hide circular dependencies, force the runtime and test runner to load
  unrelated modules on every import, slow down type checking, and defeat
  affected-file test selection. Import from the owning module directly. Reserve
  an entry barrel strictly for the public Application Programming Interface
  (API) surface of a published package.
