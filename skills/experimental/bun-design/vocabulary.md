# Vocabulary

The terms this skill uses, each defined once.

- **Eager pipe drain:** Bun's `Bun.spawn` behaviour where an unread `stdout: "pipe"` is drained into memory automatically, preventing child deadlock at the cost of unbounded memory growth.
- **Startup env snapshot:** the Bun 1.4.4 behaviour where `Bun.spawn` and `Bun.spawnSync` inherit the startup environment rather than later mutations to `process.env` unless `env` is passed explicitly.
- **FileSink:** Bun's incremental file and child-stdin writer whose `write()` returns `number | Promise<number>`, whose `flush()` paces backpressure, and which keeps the process alive until `end()` or `unref()`.
- **Shell builtin:** one of the cross-platform commands Bun Shell (`$`) executes in-process (`rm`, `ls`, `cat`, `mv`, `mkdir`, `which`, `echo` and others) with a subset of GNU/BSD flags instead of spawning a system binary.
- **Raw shell interpolation:** passing `{ raw: value }` to Bun Shell (`$`), which disables automatic argv escaping for that value.
- **Pinned-Bun probe:** an automated test verifying empirical Bun behaviour observed on a pinned version (such as the Bun 1.4.4 runs) that official documentation does not guarantee across minor upgrades.
