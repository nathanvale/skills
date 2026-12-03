# Vocabulary

The terms this skill uses, each defined once.

- **Accessibility observer (`AXObserver`):** a per-app macOS Accessibility notification handle whose `CFRunLoopSource` must be attached to a running run loop to deliver window events.
- **Event tap (`CGEventTap`):** a Core Graphics Mach port hook (`CGEvent.tapCreate`) that inspects (`.listenOnly`) or rewrites and drops (`.defaultTap`) input events on the run loop that owns its source.
- **Designated requirement:** the code-signing identity expression (`codesign -d -r-`) that macOS TCC stores to recognise an app across rebuilds; an ad hoc binary gets only a per-build `cdhash`.
- **Hardened runtime:** the code-signing option (`--options=runtime`) required for notarisation, paired with XML entitlements only for resources the binary calls.
- **Login item status (`SMAppService.Status`):** the Service Management state machine (`.notRegistered`, `.enabled`, `.requiresApproval`, `.notFound`) checked before calling `SMAppService.mainApp.register()`.
- **Trusted but blind:** a process for which `AXIsProcessTrusted()` returns `true` while Accessibility reads return `.cannotComplete` or empty results (for example inside App Sandbox or against a stalled target app).
- **Window-system port:** the narrow `Sendable` protocol (`WindowSystem`) separating domain rules from macOS Accessibility and Core Graphics, backed by one `FakeWindowSystem` in fast tests and an opt-in real-Mac adapter in parity tests.
- **Opt-in parity suite:** a serialised Swift Testing suite (`@Suite(.serialized)`, `.enabled(if:)`) that runs the same scenario table against the real macOS adapter when explicitly enabled with Accessibility permission.
- **Swift 6.4.2 probe:** an empirical check compiled or inspected locally on Apple Swift 6.4.2 (macOS 27.2, arm64) where official documentation is silent; treated as toolchain evidence, not a permanent guarantee.
