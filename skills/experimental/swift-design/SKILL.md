---
name: swift-design
description: "Write, change or review Swift for macOS apps and CLIs: Accessibility observers, CGEventTap, hotkeys, permissions, SMAppService login items, Developer ID signing and notarisation, Swift 6 concurrency, SwiftPM and Swift Testing; prefer a compiler or test gate over prose, and teach when asked."
---

# Swift Design

- **Situations:** scan [situations.md](situations.md) before review, new code or tests, or when Decide leaves doubt.
- **Citing:** cite the row's URL and heading, source file, forum reply or Swift 6.4.2 probe; open [sources.md](sources.md) only to refresh, and [owned-copies.md](owned-copies.md) before book citations.
- **Terms:** open [vocabulary.md](vocabulary.md) for Swift and macOS terms or in Teach mode.
- **Gates:** after every finding, change or teach answer, name the [gates.md](gates.md) gate.

## Steer (default)

You were asked to design, write or change Swift for a macOS app or CLI.

1. **Apply** Decide below; keep the window system behind a protocol port, and point TypeScript spec work to `typescript-design`.
2. **Update** every reader and test: search old names; list unseen ones. For test edits, call the Skill tool with `test-design` (prove guards red with a planted fault).
3. **Check** [review-checklist.md](review-checklist.md) (one-function change: **Always** and touched lines).

<!-- BEGIN:skills-blocks-steer-mode-done -->

Steer is done when your final reply gives the result of every line of Done and names the gate you added or proposed.

<!-- END:skills-blocks-steer-mode-done -->

## Review

You were asked to review Swift for a macOS app or CLI.

<!-- BEGIN:skills-blocks-review-mode -->

Change nothing. Open [review-checklist.md](review-checklist.md) and walk every line of it, one at a time.

Trace each finding through the code before you report it. A defect visible in the code itself, such as a timer not cleared in `finally`, is traced; label as a guess only a claim that needs runtime behaviour you could not check.

Report each finding with its file, line, traced or guess, the checklist line it hits, the smallest fix and any gate that would hold it. Then give one verdict: **sound**, **fix-first** or **rethink**.

Review is done when your reply names every line of review-checklist.md as a finding or as clean.

<!-- END:skills-blocks-review-mode -->

## Teach

A person asks for help understanding a Swift or macOS decision or term.

1. **Name** the decision and situations row.
2. **Show** its lesson with `open <path>` without reading it; rows without lessons have none.
3. **Cite** the row's URL and heading, source file, forum reply or Swift 6.4.2 probe.
4. **Answer** using [vocabulary.md](vocabulary.md). Teach ends when they decide; return to Steer.

## Decide

- **Observe off the main actor.** Track windows via one `AXObserver` per app, `NSWorkspace` notifications and `CGWindowListCopyWindowInfo` (never poll). Run each observer on its own `CFRunLoopRun()` thread, confining `AXUIElement`/`AXObserver` in an owning wrapper that passes `Sendable` values out. Set `AXUIElementSetMessagingTimeout`, treat action `kAXErrorCannotComplete` as uncertain (retry idempotent actions only), treat `kAXErrorInvalidUIElement` as normal, and budget AX reads per press.
- **Isolate private APIs; keep SIP on.** Put `_AXUIElementGetWindow` or `SLS*` in one private-API target behind a protocol with a public `kCGWindowNumber`, pid and exact-frame fallback (key apps by pid and bundle ID, never title or display name). Never require disabling SIP, scripting additions or Dock injection; never park hidden windows in a screen corner (use native windows and Spaces).
- **Keep taps lock-free and safe.** Run `CGEventTap` on its own run-loop thread, never main or an AX worker. Decide pass, rewrite or drop from an immutable table (no awaits, main-actor hops, heavy allocation or logging I/O); pick `.defaultTap` to rewrite, `.listenOnly` to observe, `hidutil` for system remaps. On `tapDisabledByTimeout`/`tapDisabledByUserInput`, check trust before capped re-enable or tear down; pass `userInfo` via `Unmanaged`, releasing after `CFMachPortInvalidate`.
- **Model permissions as relaunch states.** Ask only for permissions calls check (Accessibility covers listening and posting); check via Preflight (`AXIsProcessTrusted`, `CGPreflightListenEventAccess`/`PostEventAccess`), never `tcc.db`. Prompt once (`AXIsProcessTrustedWithOptions` is async), model `granted`, `denied` and `unknown until relaunch`, and offer "Quit and reopen".
- **Sign stably; ship hardened, unsandboxed.** Sign permission-holding builds with one Apple Development or Developer ID identity (Swift 6.4.2 probe: ad hoc `swift build` gets a `cdhash` requirement, dropping TCC grants). Disable App Sandbox on AX targets. Enable hardened runtime, Developer ID, `--timestamp`, XML entitlements, zero `get-task-allow` or uncalled entitlements; staple app or dmg (never zip) and read `notarytool log`. Keep core in SwiftPM, app bundle in Xcode.
- **Register login items by status.** Use `SMAppService.mainApp` (macOS 13+); read `status` before `register()`, opening `SMAppService.openSystemSettingsLoginItems()` on `.requiresApproval` instead of retrying. Report hotkey registration errors as conflicts.
- **Enforce strict concurrency and boundary errors.** Use Swift 6 mode, warnings as errors, `@MainActor` default isolation on UI targets only, a reason on each `@unchecked Sendable`/`nonisolated(unsafe)`, `Mutex` or actors over global `var`, one resume per `withCheckedContinuation`, and `MainActor.assumeIsolated` only on a proven main run loop. Swift 6.2 trap: under `MainActor` default isolation or `NonisolatedNonsendingByDefault`, AX and tap helpers run on the main actor unless marked `@concurrent` or kept in a `nonisolated` target. Use internal typed `throws(DomainFailure)` (mapping `AXError` with `unknown(Int32)`) and untyped `throws` or results on public seams.
- **Mock the port; gate real parity.** Put macOS behind `WindowSystem` with one `FakeWindowSystem` and recorded AX dumps (AeroSpace implementation, not UX). Use Swift Testing (`@Test(arguments:)`, `.enabled(if:)`, `@Suite(.serialized)`, `withKnownIssue`; never `import Testing` in app targets) behind an opt-in parity flag.

## Done

- Every Accessibility, tap, permission, login-item, concurrency and signing boundary obeys Decide.
- Every changed guard or AX call budget has a Swift Testing fake test (seen red with a planted fault) and real-Mac parity status named.
