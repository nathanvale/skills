# Vocabulary

The terms this skill uses, each defined once.

- **Zalgo:** a function that finishes synchronously on some calls and asynchronously on others.
- **Backpressure:** the signal from a slow consumer asking a writer to pause until it drains.
- **Single flight:** sharing one in-flight promise across identical concurrent callers.
- **Cooperative cancellation:** passing a signal the work checks at await boundaries to stop cleanly.
- **Keep-alive handle:** an active timer, listener, stream or child keeping the event loop alive.
- **Capability split:** handing callers only the safe operation while the owner keeps settle and kill.
