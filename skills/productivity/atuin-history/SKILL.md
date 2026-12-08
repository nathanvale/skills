---
name: atuin-history
description: Read recent or matching local shell history from Atuin as redacted command shapes through the bundled atuin-history CLI. Use when an agent needs to inspect what ran recently, debug failures in a workspace, or review agent commands without exposing raw arguments, paths, hosts, or users.
---

# Atuin history

Read local Atuin shell history as structured command shapes without exposing raw commands, argument values, directories, hosts, or users.

## Invocation

Run the bundled CLI with `--no-env-file` so Bun never loads a caller `.env` file:

```sh
bun --no-env-file <skill-dir>/dist/cli.mjs <command>
```

## Rules

- Use `recent` first. Run `doctor` once when a read refuses.
- Privacy boundary: only command shapes (allow-listed program name, option names, argument count), time, exit status, semantic outcome, duration, author kind, shell, and a relative location marker leave the CLI; raw commands, arguments, paths, hosts, users, and sessions never leave.
- `atuin mcp` is Atuin's unredacted route (raw commands, directories, hosts), so the privacy boundary holds only while it is not connected.

## Usage

| Stage | Command |
| --- | --- |
| Start of task | `recent --scope workspace` |
| Debugging | `recent --scope workspace --failed`; `search --scope workspace -- <program>` |
| Review | `recent --author agent --scope workspace --after <task start>` |
| Handoff | The review read (repeated runs kept) |
