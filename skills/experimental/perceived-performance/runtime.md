# Runtime: what Redact changes

[TanStack Redact](https://tanstack.com/redact/latest/docs/compatibility) runs the React 19 API on a **synchronous** renderer: no time slicing, no interruptible renders, no priority scheduling. Many perceived-performance tools in React's docs assume the concurrent renderer. Check which runtime the app uses (`@tanstack/redact` and its Vite plugin in `vite.config`) before choosing a fix.

| Tool | React 19.3 | Redact (default Vite presets) | What to do on Redact |
|---|---|---|---|
| `useTransition`, `startTransition` | Keeps input responsive by rendering in the background | Keeps committed content while work suspends, but each render pass is synchronous | Use it to avoid a Suspense fallback on a key change. Do not count on it to keep typing or taps responsive; memoise settled parts so each render is small |
| `useDeferredValue` | Renders the deferred value in the background | Keeps stale results; no background render | Same: memoise, split the expensive tree, measure frames |
| Suspense, streaming SSR | Fallbacks, streaming boundaries, selective hydration by priority | Fallbacks, retained DOM, streaming boundaries, event replay; no priority scheduling | Works for loaders and deferred data; a fallback that paints is still a wrong frame unless the space is reserved |
| `<ViewTransition>`, `addTransitionType` | Stable in [React 19.3](https://react.dev/blog/2026/09/09/react-19-3); React calls `startViewTransition` itself | No animation unless `redact({ features: { viewTransitions: true } })` ([support](https://tanstack.com/redact/latest/docs/REACT_19_3_SUPPORT), [experiment](https://tanstack.com/redact/latest/docs/VIEW_TRANSITION_EXPERIMENT)); Safari and Firefox unverified | Prefer the router's `viewTransition` option and CSS `view-transition-name`. If you use `<ViewTransition>`, never call `document.startViewTransition` yourself and never `flushSync` inside one (React skips the animation) |
| `useOptimistic` | Optimistic state rebased on current state, rolled back when the action finishes | Same | Fine for one form's pending state; use the query cache patterns in [symptoms.md](symptoms.md) for data shared across routes |
| `<Activity>` | Hidden content keeps state, rendered at low priority | Keeps DOM and state, disconnects effects; hidden work is synchronous | Use for in-app panes kept alive (tabs, drawers); measure the cost of hidden updates |
| Resource hints (`preload`, `preinit`) | `preload(src, { as: "image", fetchPriority: "high" })` | Implemented | Use for the LCP image when the markup cannot carry it |
| `<Profiler>` | Reports render timings | No-op | Measure with traces and Long Animation Frames instead |

Under the concurrent renderer a slow render can be split across frames; under Redact it lands in one frame. So the lever for input latency on Redact is **less work per render**: memoised settled blocks, smaller trees per update, work moved out of render.
