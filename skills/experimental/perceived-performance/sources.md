# Sources

Each term, what it means here, and a page that uses it that way.

| Term | Meaning | Source |
|---|---|---|
| Response time limits | 0.1 s feels instant, 1 s keeps the flow of thought, 10 s keeps attention | [Nielsen Norman Group](https://www.nngroup.com/articles/response-times-3-important-limits/) |
| Performance budget | Limits on metrics, set before the change | [web.dev](https://web.dev/articles/performance-budgets-101) |
| INP | Interaction to Next Paint; good is 200 ms or less at the 75th percentile of field page loads; lab runs measure interaction latency | [web.dev](https://web.dev/articles/inp) |
| RAIL | Response 100 ms, about 10 ms of work per animation frame, idle in 50 ms chunks | [web.dev](https://web.dev/articles/rail) |
| Long Animation Frames | Frames over 50 ms, with script attribution | [Chrome for Developers](https://developer.chrome.com/docs/web-platform/long-animation-frames) |
| Lab and field data | Lab is a controlled run; field is real users | [web.dev](https://web.dev/articles/lab-and-field-data-differences) |
| Lighthouse throttling | Simulated (default) and DevTools methods, and how they differ | [Lighthouse docs](https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md) |
| Hydration match | Server HTML must equal the first client render | [react.dev](https://react.dev/reference/react-dom/client/hydrateRoot) |
| Dehydrate and hydrate | Server-filled query cache carried into the browser | [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr), [Router integration](https://tanstack.com/router/latest/docs/integrations/query) |
| Optimistic update | Show the change first, roll back on error | [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates) |
| Preloading by intent | Load on hover or touchstart | [TanStack Router](https://tanstack.com/router/latest/docs/framework/react/guide/preloading) |
| Speculation Rules | Declarative prefetch and prerender of likely next pages | [Chrome for Developers](https://developer.chrome.com/docs/web-platform/prerender-pages) |
| Shared element transition | Same `view-transition-name` on both pages morphs one element into the other | [Chrome for Developers](https://developer.chrome.com/docs/web-platform/view-transitions/same-document) |
| Smooth streaming | Re-chunk bursty model output into words at a steady pace | [AI SDK smoothStream](https://ai-sdk.dev/docs/reference/ai-sdk-core/smooth-stream) |
| Jitter buffer | Smooth bursty arrivals into steady playout (the model for reply pacing) | [Wikipedia](https://en.wikipedia.org/wiki/Jitter#Jitter_buffer) |
| Percentiles over means | Latency targets set at percentiles, because means hide the tail | [Google SRE book](https://sre.google/sre-book/service-level-objectives/) |
| Lighthouse variability | The median of 5 runs is about twice as stable as one | [Lighthouse docs](https://github.com/GoogleChrome/lighthouse/blob/main/docs/variability.md) |
| Synchronous renderer | Redact runs the React 19 API without time slicing; view transitions are opt-in | [TanStack Redact](https://tanstack.com/redact/latest/docs/compatibility) |
| Deferred data | An unawaited loader promise streams into a Suspense boundary | [TanStack Router](https://tanstack.com/router/latest/docs/guide/deferred-data-loading) |
| Network mode | Offline mutations pause instead of failing | [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/guides/network-mode) |
| Back/forward cache | Instant Back from a page kept in memory; open connections can block it | [web.dev](https://web.dev/articles/bfcache) |
| Field measurement | Core Web Vitals from real users, with attribution | [web-vitals](https://github.com/GoogleChrome/web-vitals) |
