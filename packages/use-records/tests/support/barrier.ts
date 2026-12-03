import type { Ran, RunOptions } from "./report-cli.ts";

type Child = Bun.Subprocess<"pipe", "pipe", "pipe">;

export async function writersAtBarrier(
  count: number,
  cli: string,
  argsFor: (index: number) => readonly string[],
  options: RunOptions,
): Promise<readonly Ran[]> {
  const children: Child[] = Array.from({ length: count }, (_, index) =>
    Bun.spawn(
      [
        "/bin/sh",
        "-c",
        'printf "ready\\n"; read go; exec "$@"',
        "writer",
        process.execPath,
        cli,
        ...argsFor(index),
      ],
      {
        cwd: options.cwd,
        env: options.env,
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
      },
    ),
  );
  const ready = children.map(() => Promise.withResolvers<void>());
  const outputs = children.map(async (child, index) => {
    const reader = child.stdout.getReader();
    const decoder = new TextDecoder();
    let seen = "";
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      seen += decoder.decode(chunk.value, { stream: true });
      if (seen.includes("ready\n")) ready[index]?.resolve();
    }
    ready[index]?.resolve();
    return seen + decoder.decode();
  });
  const watchdog = setTimeout(() => {
    for (const child of children) child.kill("SIGKILL");
  }, 20_000);
  try {
    await Promise.all(ready.map((gate) => gate.promise));
    for (const child of children) {
      await child.stdin.write("go\n");
      await child.stdin.end();
    }
    return await Promise.all(
      children.map(async (child, index) => {
        const [stdout, stderr, exitCode] = await Promise.all([
          outputs[index] ?? Promise.resolve(""),
          new Response(child.stderr).text(),
          child.exited,
        ]);
        return {
          exitCode,
          signal: child.signalCode === null ? null : String(child.signalCode),
          stdout: stdout.replace("ready\n", ""),
          stderr,
        };
      }),
    );
  } finally {
    clearTimeout(watchdog);
    for (const child of children)
      if (child.exitCode === null) child.kill("SIGKILL");
  }
}
