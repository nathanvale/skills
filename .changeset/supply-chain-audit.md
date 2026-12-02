---
"skills": patch
---

Installs now refuse npm package versions published less than three days ago (`minimumReleaseAge = "3d"` in `bunfig.toml`); GitHub-sourced dependencies such as `agent-cli-kernel` are not affected. The hosted check runs `bun audit --audit-level=high` and fails on a high or critical advisory. `cross-spawn` moves from 7.0.6 to 7.1.0 to clear the critical Windows command-injection advisory GHSA-ghv9-86vm-4v8m. `bun run doctor` now names each high or critical advisory with the direct dependency that brings it in, without changing its exit code.
