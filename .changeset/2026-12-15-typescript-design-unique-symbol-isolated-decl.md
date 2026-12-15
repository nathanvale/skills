---
"skills": patch
---

Upgrade `typescript-design` brand snippet in `decide.brand` to use `declare const __brand: unique symbol` (preventing structural forgery and string `keyof` pollution) and add `isolatedDeclarations` to `gates.md` for library and monorepo package boundaries in TypeScript 7.x.
