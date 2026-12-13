# Symptoms: cause to confirm, fix, proof

Find the row by what the person sees. Confirm the cause with a measurement before applying the fix. Each fix names its proof; procedures are in [proofs.md](proofs.md).

| Symptom | Cause to confirm | Fix | Proof |
|---|---|---|---|
| Load shows a greeting, skeleton or spinner, then the content | Data read in an effect after hydration; preference read from `localStorage` after hydration | A route loader; or [server state in a dehydrated query cache](#server-state-in-a-dehydrated-query-cache) when the data outlives the route; preferences in a cookie read by a loader. Weigh the [server wait](#server-wait-against-first-paint) | Load frame test: 0 wrong frames; raw HTML equals hydrated DOM |
| Back or return flashes empty, then reloads | Remount starts from empty client state | Same query cache; `staleTime` per key so return reads from memory | Step frame test: 0 wrong frames; 0 reads on return |
| Tap a link, page appears late | Route chunk and data fetched only on click | [Preload by intent](#preload-by-intent) | Tap to first frame of the new page (median); reads counted per hover, scroll, tap |
| Press shows late or never on touch | Measure it: in the Bestie Books runs, Chromium touch showed `:active` 137 to 203 ms after `pointerdown`, and WebKit never showed it on some controls | [Pressed on the next frame](#pressed-on-the-next-frame) | Frames from `pointerdown` to pressed style == 1 |
| Moving between pages jumps | Nothing connects the element on the old page to the new | [Shared element view transition](#shared-element-view-transition) | Glides counted forward and Back; glide frames under 10 ms; fallback test |
| A mutation feels slow | UI waits for the server round trip | [Optimistic update](#optimistic-update), only where rollback is safe and visible | Change painted within 100 ms; a seeded server failure shows the rollback |
| A streamed reply lands in bursts | Server or poll delivers whole paragraphs | [Smooth streaming](#smooth-streaming) at the display layer | Most characters in one frame; finish time after stream end; CLS 0 |
| Content jumps just after load | Something measured or toggled after hydration (overflow, `hidden="until-found"`, a placeholder hidden with `display`) | [Settle before first paint](#settle-before-first-paint) | Screenshots from the first frame equal the final frame; CLS 0 |
| Entrance animation replays on every reload | Animation keyed to "fresh" content the server renders | Animate only content that arrives on a page already painted | Count entrance animations on load and reload: 0 |
| Largest image paints late | Split LCP into its sub-parts (time to first byte, resource load delay, load duration, render delay) and find the big one | Eager-load every image in the first viewport; `fetchpriority="high"` on the LCP image (or React `preload(src, { as: "image", fetchPriority: "high" })` when markup cannot carry it); `Cache-Control: immutable` for hashed assets | Lighthouse LCP and a DevTools trace, both throttling modes ([optimize LCP](https://web.dev/articles/optimize-lcp)) |
| A pending spinner or skeleton shows during a move | A route `pendingComponent` shown after `pendingMs` (default 1000 ms, then held at least `pendingMinMs`, default 500 ms) | Leave `pendingComponent` unset so the old page stays until the new one is ready, or set `pendingMs` and `pendingMinMs` on purpose; wrap a suspense key change in `startTransition` so the committed view stays | Step frame test: 0 wrong frames on the slowest move |
| Scroll place lost on Back, or a scroller opens at the wrong place | Element scroll not keyed, or restored after hydration | Window: `scrollRestoration: true`; elements: `data-scroll-restoration-id` with `useElementScrollRestoration`, and `getScrollRestorationKey` to choose the key ([scroll restoration](https://tanstack.com/router/latest/docs/guide/scroll-restoration)); a place that must hold before first paint is set by a [`ScriptOnce`](https://tanstack.com/router/latest/docs/guide/document-head-management) | Frame test records `fromEnd` or `scrollTop`: 0 wrong frames |

## Server wait against first paint

Rendering data on the server moves the first paint back by the data's wait: the skeleton was early, the finished page is later. Lighthouse LCP can get worse while wrong frames drop to 0. Report both and pick per piece of the page:

- **Critical content** (what the person came for): wait for it, so the first frame is the final one.
- **Slow extras** (descriptions, recommendations): first choice, start the read in the loader without awaiting it (`void context.queryClient.query(extra(id)).catch(noop)`, or return an unawaited promise) and stream it into a Suspense boundary whose fallback reserves the space ([deferred data loading](https://tanstack.com/router/latest/docs/guide/deferred-data-loading), [Suspense](https://react.dev/reference/react/Suspense)). Fallback when streaming is not possible: a wait budget (for example 250 ms); if the extra misses it, render without it in a reserved space and fill it after, with `staleTime: 0` so it is read again.
- Measure the server response time on baseline and branch; a change equal to the data wait is expected, not a regression to hide.

## Server state in a dehydrated query cache

A plain route loader is enough when the data is read once per visit and nothing else writes it. Move to a query cache when the data must outlive the route (Back without a read), is written by a stream or a mutation, or is shared across routes.

Route loaders fill a query cache built once per server request and once in the browser; the SSR integration ships it in the HTML, so the first client render matches the server and nothing loads after hydration.

```ts
// router.tsx
export function getRouter() {
  const queryClient = new QueryClient();
  const router = createRouter({ routeTree, context: { queryClient } });
  setupRouterSsrQueryIntegration({ router, queryClient });
  return router;
}

// one queryOptions factory per key, shared by loader and component
const chat = (id: string) =>
  queryOptions({
    queryKey: ["chat", id],
    queryFn: () => readChat({ data: id }),
    staleTime: Number.POSITIVE_INFINITY, // a live stream keeps it current
  });

// route: loader fills the cache, component suspends on the same key
// (ensureQueryData and prefetchQuery are deprecated in favour of queryClient.query)
loader: ({ context, params }) => context.queryClient.query(chat(params.id)),
const { data } = useSuspenseQuery(chat(id));
```

- **Only server state** goes in the cache. A draft or unsent item stays in component state until the server creates it.
- **`staleTime` by how the key stays current:** `Infinity` when a stream or your own writes keep it current (invalidation still re-reads it; `'static'` blocks even that, so use it only for data that never changes); `0` when the data can be incomplete (for example a slow enrichment that missed its wait), so it is read again; `refetchOnWindowFocus: "always"` for lists another device can change.
- **Streams write into the cache** with `setQueryData(key, (old) => next)`, immutably, never by mutating `old`.
- **Pass the `signal`** from the query function context to `fetch` or the server function, so a read for a page the person left is cancelled.
- **`gcTime`:** keep the default unless an experiment shows a wrong frame. Test it by building with a tiny client `gcTime` (client only: `isServer ? Infinity : n` style, the server client is per request anyway) and running the frame test; the router keeps the old page until the loader resolves, so collected data usually costs reads, not wrong frames.
- **Never** persist the cache to browser storage on a shared device.
- Put the `queryOptions` and cache writes in one module with reads injected, and test it over a real `QueryClient` with stub reads (seed faults: `staleTime: 0`, a mutated `old`, a missed list update).
- **Cost:** measure the library's gzip bytes before adding it. Observed in Bestie Books: adding 11.5 KiB moved simulated mobile LCP by 157 ms while DevTools-throttled LCP moved 6 to 34 ms and real LCP stayed at first paint. When the two methods disagree, report both ([throttling](https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md)) before calling it a regression.

Preferences that change the first paint (text size, theme) live in a cookie that the root loader reads, not in `localStorage`. Migrate an old `localStorage` value to the cookie once. A loader's result is cached, so after the person changes the preference, read it where it changes: one reader for server and browser (`createIsomorphicFn`: the request cookie on the server, `document.cookie` in the browser) behind `useSyncExternalStore`, or write the cookie and call `router.invalidate()`. If a value can only be known in the browser, set it before hydration with [`ScriptOnce`](https://tanstack.com/router/latest/docs/guide/document-head-management) and keep the markup it touches the same on server and client.

## Preload by intent

```ts
createRouter({
  defaultPreload: "intent",      // hover after 50 ms, touchstart at once
  defaultPreloadStaleTime: 0,    // the query cache decides freshness, not the router
});
```

- With a query cache, set the router's preload stale time to 0 so every loader asks the cache; otherwise a hover then click can read twice or keep stale data.
- Only router `Link`s preload; a `Link` that must never preload gets `preload={false}`. `beforeLoad` runs on every preload, so it holds no side effects. Anything that downloads, borrows, buys or spends a quota is a plain `<a>` or `<button>` that never preloads; prove it by counting requests to those routes while hovering them (expect 0).
- Scrolling past links must read nothing; a touch that starts a scroll on a link may read once.
- **Speculation Rules** prerender only full document loads; route changes inside a single-page app cannot use them ([prerender pages](https://developer.chrome.com/docs/web-platform/prerender-pages)), and Safari does not support them. In a TanStack Start app, preloading by intent is the tool. Speculation Rules fit only links that leave the app for another document, and never a download URL.

## Pressed on the next frame

```ts
const pressable = "button, a[href], summary";
function holdUntilLetGo(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return;
  const held = (event.target as Element | null)?.closest<HTMLElement>(pressable);
  if (!held || held.matches(":disabled, [aria-disabled='true']")) return;
  held.dataset.pressed = "";
  const release = () => {
    delete held.dataset.pressed;
    for (const kind of ["pointerup", "pointercancel", "dragstart"]) removeEventListener(kind, release, true);
  };
  for (const kind of ["pointerup", "pointercancel", "dragstart"]) addEventListener(kind, release, true);
}
addEventListener("pointerdown", holdUntilLetGo, { capture: true, passive: true });
```

```css
button, a[href], summary { touch-action: manipulation; }
button:is(:active, [data-pressed]):not(:disabled) { filter: brightness(0.86); } /* no transition */
@media (prefers-reduced-motion: no-preference) {
  button { transition: scale 120ms ease-out; } /* compositor-only, eased release */
  button:is(:active, [data-pressed]):not(:disabled) { scale: 0.96; }
}
```

The brightness change shows the press for everyone, at once; the scale and its transition move, so they live only inside the motion query. Animate only `scale`, `translate`, `opacity` (compositor-only); a transition on `filter` repaints. `touch-action: manipulation` drops the double-tap zoom wait ([touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/touch-action)).

Cost to report: a one or two frame pressed flash when a touch scroll starts on a control, before the browser cancels it. Press depth is a taste call for the person.

## Shared element view transition

- Name **only the chosen element** on the old page (mark it, for example `data-lifted`, then `view-transition-name: work-cover` on it) and the same names on the new page. Names must be unique. For many elements that move within one page (a list reordering), `view-transition-name: match-element` gives each a unique name without building names by hand; a morph across pages still needs one explicit shared name.
- Do not animate an element, or an ancestor of it, with its own CSS animation during the view transition; the snapshot captures a moving target.
- Use **transition types** for the route pairs that morph, including history moves, so other moves stay plain. In TanStack Router, `defaultViewTransition: { types: (move) => ... }` returning `false` for other moves and under reduced motion.
- A group that exists only on the new page paints **above** shared groups and can cover the reverse glide. Drop other names during the typed transition: `:root:active-view-transition-type(work) .card { view-transition-name: none !important; }`.
- Gate types with `CSS.supports("selector(:active-view-transition-type(x))")`; without them, move at once. Gate every place a transition starts the same way: `defaultViewTransition`, a `Link`'s `viewTransition` prop and a `navigate({ viewTransition })` call, each off under reduced motion and without support.
- On Redact, the router's option and CSS are the path; React's `<ViewTransition>` does not animate unless enabled (see [runtime.md](runtime.md)).
- **Focus:** after the move, focus the new page's heading (`tabIndex={-1}`) once the transition's `finished` promise settles, or at once in the fallback.
- Pick duration and easing by experiment against the RAIL frame budget; a crossfade on text (old out fast, new in slightly late) stops ghosting.
- The page swap frame (the framework drawing the new page in the transition callback) sits in the 100 ms response window, not in the animation budget. Compare it with the baseline's swap, which may run in a `popstate` listener instead.

## Optimistic update

```ts
useMutation({
  mutationFn: send,
  onMutate: async (message) => {
    await queryClient.cancelQueries({ queryKey: key });
    const before = queryClient.getQueryData(key);
    queryClient.setQueryData(key, (old) => withPending(old, message));
    return { before };
  },
  // v5: (error, variables, onMutateResult, context)
  onError: (_error, message, onMutateResult) => {
    queryClient.setQueryData(key, (old) => markedNotSent(old, message) ?? onMutateResult?.before);
  },
  onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
});
```

- **Simplest first:** when only one component shows the pending item, render it from the mutation's `variables` while `isPending` (or `useMutationState` from elsewhere) and leave the cache alone ([optimistic updates](https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates)). Move to the cache version above when several views show the item.
- Use it where a failure can be shown in place and retried (a sent message marked "not sent, retry"). Never let an item silently disappear.
- Prefer waiting for the server's answer and writing it into the cache when the server computes the result (a saved profile the server normalises).
- Prove no duplicate after retry, and the rollback with a seeded server failure (a rejected `mutationFn` or a 500). An offline mutation does not fail: with the default `networkMode: 'online'` it **pauses** until the connection returns, so `onError` never runs ([network mode](https://tanstack.com/query/latest/docs/framework/react/guides/network-mode)). Test the paused state (`isPaused`) as its own case, or set `networkMode: 'always'` in that test.

## Smooth streaming

Keep the data layer honest and pace only the display: the cache receives every chunk the moment it arrives; one view hook decides how much to show.

```text
behind = arrived - shown
wanted = slowest + behind / catchUp          # catches up as the buffer grows
rate   = ease toward wanted over rateEase     # no sudden bursts
if ended: rate >= behind / (time left of endDrain)
shown  = min(arrived, shown + rate * elapsed), cut at the last word end
```

- Pick the constants by **replaying recorded arrival logs** (timing and length only) through two or three prototype pacers and comparing: characters behind when the next chunk lands, finish time after the end, most characters in one frame. A fixed rate falls ever further behind; pure time easing jumps.
- Cut at word ends that do not split markup (bold, italic, a linked title).
- Show whole: messages present on mount or switch, the person's own messages, and everything under reduced motion.
- Render settled text as memoized blocks so each frame renders only the tail.
- A "working" line that gives way keeps its space; hiding it with `display` moved layout (CLS 0.15 on a phone).
- Screen readers get each finished paragraph once through the status region, never word by word.
- Close the stream on `pagehide` so the page can enter the back/forward cache.
- `experimental_streamedQuery` turns an async iterable into a query that stays `fetching` until the stream ends ([reference](https://tanstack.com/query/latest/docs/framework/react/reference/functions/experimental_streamedQuery)); it fits a finite reply. An endless follow of a live chat is better written into the cache with `setQueryData` as above.
- Put the pacing in a pure module with an injected clock and test it with seeded faults (no catch-up, no drain, instant reveal, cut inside markup, shows past what arrived).

## Settle before first paint

When something must be measured in the browser (does a description overflow two lines?), measure it during parse with a small server-rendered inline script that adds a rule to a constructed stylesheet. Leave the markup alone: an attribute set before hydration can make the framework re-render the whole tree, which a node identity check catches. Keep hidden-but-findable content out of the flow (`.more[hidden] { position: absolute; }`) so it adds no gap when it switches to `hidden="until-found"`. Check Safari's support for `hidden="until-found"` on the target version; where it is missing the content stays hidden from find-in-page, a trade-off to name. Use the framework's script helper ([`ScriptOnce`](https://tanstack.com/router/latest/docs/guide/document-head-management)) for the inline script so it runs once before hydration. Reach for `content-visibility: auto` with `contain-intrinsic-size` only when a long list or thread is measured as heavy to render.
