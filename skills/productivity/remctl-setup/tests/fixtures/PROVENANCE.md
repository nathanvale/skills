# RemCTL v2.8.0 source fixtures (from source, unrecorded)

Status: from source, unrecorded (RemCTL is not yet installed on this Mac; real recorded replies replace these in ticket #90).
Upstream: `https://github.com/viticci/remctl` tag `v2.8.0` (tag object `6ee88cb`, commit `b183f01`).

- `version.stdout`: bare semver `2.8.0` (`remctl` line 71 `VERSION = "2.8.0"`, line 15397 `p.add_argument("--version", action="version", version=VERSION)`).
- `agent-report-ok.json`: fictional healthy `remctl doctor --for-agent --json` shape (`remctl` lines 14355 to 14394: `ok`, `warnings`, `failures`, `access.effective.ready`, `capabilityHost.fullReady`, `capabilityHost.app.signature.teamID`, `checks[{ name, status, detail, fix }]`).
- `agent-report-duplicate.json`: fictional `remctl doctor --for-agent --json` report with a duplicate Claude Code MCP connection (`remctl` line 14255, line 14781 `MCP_STALE_REASONS["duplicate"]`).
- `duplicate-phrase.txt`: exact reason phrase `duplicates the connection the RemCTL plugin already provides` (`remctl` line 14781).
- `signer-team-id.txt`: release Developer ID `4W35M4UN6R` (`install.sh` line 214 `certificate leaf[subject.OU] = "4W35M4UN6R"`, surfaced as `capabilityHost.app.signature.teamID` or `capabilityHost.signature.teamID` per `remctl_broker.py` line 1113 and `remctl` line 14432).
