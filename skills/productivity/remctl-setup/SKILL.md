---
name: remctl-setup
description: Install, verify, connect, or upgrade RemCTL for Apple Reminders on macOS using the bundled remctl-setup doctor CLI and guided attended steps.
---

# RemCTL Setup

Install, verify, connect, and upgrade RemCTL (`viticci/remctl`) on macOS. Run every step an agent can run safely, and hand the person at the Mac only the **Attended step**s that macOS reserves for them.

`doctor` never reads reminders; the MCP tools do, by design.

## Run doctor first

Always start with the bundled read-only doctor:

```sh
bun --no-env-file <skill-dir>/dist/cli.mjs doctor --json
```

Pass `--no-env-file` so Bun never loads a project `.env`. Follow only the steps whose guarding finding failed or warned.

## Walkthrough

### 1. All checks ok (`worst` is `ok`)

If no specific app connection (such as Raycast in Step 4) was requested, stop. RemCTL is installed, verified, and ready for agents. Otherwise continue to Step 4 for the requested app.

### 2. Install RemCTL (`installed` or `identity` fails)

Download `RemCTL-arm64.dmg` from the latest `viticci/remctl` release and open `Install RemCTL`. On an Intel Mac, clone `viticci/remctl`, run `xcode-select --install`, then run `./install.sh --from-source --bootstrap`.

If `identity` failed with `not-remctl`, another `remctl` binary (such as a Homebrew Kerberos client) comes first on `PATH`; put RemCTL's commands folder first on `PATH`. If it failed with `client-python-failed`, put Python 3.10 or newer first on `PATH` (`xcode-select --install` provides `/usr/bin/python3`).

Hand the person at the Mac each attended step in order and wait for them to confirm:

1. **Gatekeeper's Open**: click **Open** when macOS asks to allow the installer.
2. **Mac password**: enter the Mac administrator password when the installer requests it.
3. **Reminders Allow**: click **Allow** on the Reminders permission prompt.
4. **Automation Allow**: click **Allow** on the Automation permission prompt.
5. **Full Disk Access**: add the RemCTL Capability Host app in System Settings -> Privacy & Security -> Full Disk Access.

After the Full Disk Access grant, restart the host, then rerun `doctor`:

```sh
launchctl kickstart -k "gui/$(id -u)/net.macstories.remctl.capability-host"
```

### 3. Finish readiness and permissions (`ready` or a permission finding fails)

Run:

```sh
remctl onboard --json --no-mcp
```

Never run bare onboarding without `--json` (it prompts interactively). For a missing Full Disk Access grant, you may also run `remctl permissions full-disk-access`.

Hand the person at the Mac each attended step that onboarding reports. If Full Disk Access changed, restart the host:

```sh
launchctl kickstart -k "gui/$(id -u)/net.macstories.remctl.capability-host"
```

Then rerun `doctor`. If an Automation check warns with `targetNotRunning`, run `open -g -a Reminders` and rerun `doctor`.

### 4. Connect AI apps (one row per installed harness)

Skip any harness that is not installed on the Mac.

| Harness | Action |
| --- | --- |
| Claude Code | Install the plugin with `claude plugin marketplace add viticci/remctl` and `claude plugin install remctl@remctl`. Never also run `remctl mcp install --client claude-code` (that causes `mcp-duplicate`; remove duplicates with `remctl mcp remove --client claude-code`). |
| Codex | Use RemCTL's Codex plugin. For the Codex CLI alone, run `remctl mcp install --client codex`. |
| Claude Desktop and Cowork | Run `remctl mcp install --client claude-desktop`, then wait for an attended restart of the app. |
| Hermes | Run `remctl mcp config --format hermes` and hand the printed config to the person for an attended paste. |
| Pi | Nothing to connect (Pi does not support MCP by design). Pi agents call `remctl <command> --json` through the shell. |
| Raycast | When Raycast is installed, run `open "raycast://extensions/viticci/remctl"` to open the RemCTL extension's store page. Clicking **Install** is an attended step (the extension carries its own RemCTL Status command). |

Other devices over Tailscale are out of scope for this walkthrough; never read or print the MCP token.

Rerun `doctor` after connecting: `remctl:mcp_clients` reports a missing or stale connection and `mcp-duplicate` reports a Claude Code plugin duplicate. `doctor` adds no harness checks of its own, and none for Raycast.

### 5. Upgrade (`version` warns `behind-latest`)

Follow the upgrade route `doctor` names (`download` installer or `source` rebuild with `git pull` and `./install.sh --from-source`). Reconnect AI apps after an upgrade, then rerun `doctor`.
