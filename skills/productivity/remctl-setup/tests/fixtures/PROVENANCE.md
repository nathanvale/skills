# RemCTL v2.8.0 recorded fixtures

Status: recorded from real RemCTL v2.8.0 on macOS (arm64) on 8 December 2026; every personal path, username, host, and machine identifier replaced with fictional values.
Upstream: `https://github.com/viticci/remctl` release `v2.8.0` (tag object `6ee88cb`, commit `b183f01`).

- `version.stdout`: recorded from `remctl --version` (bare semver `2.8.0`).
- `agent-report-ok.json`: recorded from `remctl doctor --for-agent --json` (all 17 checks, `access`, `capabilityHost` with `app.signature.teamID = "4W35M4UN6R"`, `context`, `agent_note`), with personal paths replaced by `/opt/example-home` and `completion_fpath` normalized to `ok` for the all-ok baseline.
- `agent-report-duplicate.json`: recorded `remctl doctor --for-agent --json` shape with `mcp_clients` set to the duplicate Claude Code MCP connection warning (`remctl` v2.8.0 `MCP_STALE_REASONS["duplicate"]`).
- `duplicate-phrase.txt`: exact reason phrase `duplicates the connection the RemCTL plugin already provides` (`remctl` v2.8.0 line 14781).
- `signer-team-id.txt`: observed real Developer ID `4W35M4UN6R` from `capabilityHost.app.signature.teamID`.
