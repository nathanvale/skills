# Situations

Find the row that matches what you see in the code. Each row names its source;
see [sources.md](sources.md).

| You see | Reach for | Source | Lesson |
| --- | --- | --- | --- |
| A number with a unit: timeout, size, port, count | A branded type with one checking constructor | TypeScript Handbook, narrowing; Clausen, *Five Lines of Code*, 7.3 |  |
| An identifier passed between functions | A branded type | TypeScript Handbook |  |
| Input from outside: arguments, environment, files, JSON, network | Parse `unknown` once into a readonly type | Alexis King, "Parse, don't validate"; Meyer, *Object-Oriented Software Construction*, 11.6 |  |
| A function that can fail in an expected way | A result union | TypeScript Handbook, narrowing |  |
| A value with modes or states | A discriminated union and a `never` check | TypeScript Handbook, narrowing; typescript-eslint `switch-exhaustiveness-check` |  |
| A boolean parameter | A named option or a union | Fowler, *Refactoring*, Remove Flag Argument |  |
| A fixed set of strings | A literal union or an `as const` object | TypeScript Handbook |  |
| The same shape written in two places | Derive one from the other (`Pick`, `typeof`) | TypeScript Handbook, creating types from types |  |
| A runtime check the compiler should learn from | A type guard or an assertion function | TypeScript Handbook, narrowing |  |
| Logic that reads the clock, randomness, environment or files | Pass it in from one wiring point, typed by what the caller needs | van Deursen and Seemann, *Dependency Injection*, chapters 1 and 5 |  |
| An invariant written in a comment | Remove it by design; else make the type system enforce it; else a test | Clausen, *Five Lines of Code*, 7.3 |  |
| A rule a reviewer keeps repeating | A compiler option or a lint rule | typescript-eslint rules; Ford et al., *The Hard Parts*, fitness functions |  |
