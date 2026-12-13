# Proofs

Every proof runs on a **production build**, baseline and branch side by side, with the same fake world. Report medians, name the tool version, and keep throwaway probes outside the repository; commit only the tests that guard the change.

## Setup

- **Two builds:** baseline (`main`) built in its own worktree and served on one port; branch on another. Build each after its last edit.
- **Edge:** if production sits behind a CDN that compresses, put a gzip front in the local server for both builds so Lighthouse and transfer sizes are fair.
- **Fake world:** made-up records, a stub backend and a stand-in for any agent or paid API; no real keys, no real user data, no network. Serve download and quota routes as 403 so no run can spend them.
- **Devices:** a desktop context (1280 x 800) and a phone or tablet context (`isMobile`, `hasTouch`, `deviceScaleFactor`), CPU throttled 4x through CDP `Emulation.setCPUThrottlingRate`. Add a WebKit context for the target if it is Safari.
- **Touch in Chromium:** use CDP `Input.synthesizeTapGesture`; `dispatchTouchEvent` never sets `:active`.
- **Touch in WebKit:** `touchscreen.tap` presses and releases in one frame and can fire a second `pointerdown`; dispatch a held `PointerEvent` (`pointerdown`, wait, `pointerup`) to measure the press, and count only the first `pointerdown`. It gives no lead time before the click, so the lab cannot show what preloading by intent gains in WebKit.
- **Browser versions:** pin `playwright-core` to the version whose browsers are installed (`~/Library/Caches/ms-playwright`) instead of downloading new ones.

## Frame recorder (wrong frames)

Inject before any page script runs (`page.addInitScript`). Each frame, read a small **state key** of what the person can see, and keep it when it changes.

```ts
export function recordFrames() {
  const now = () => ({
    page: document.querySelector("main.detail") ? "detail" : document.querySelector(".list") ? "list" : "none",
    title: document.querySelector("h1")?.textContent?.trim() ?? null,
    placeholders: document.querySelectorAll('.skeleton, [aria-busy="true"]').length,
    items: document.querySelectorAll("li.item:not([hidden])").length,
    fromEnd: (() => { const s = document.querySelector(".scroller"); return s ? Math.round(s.scrollHeight - s.scrollTop - s.clientHeight) : null; })(),
  });
  const frames: unknown[] = [];
  let last = "";
  const tick = () => {
    if (document.body) { const f = now(); const k = JSON.stringify(f); if (k !== last) { last = k; frames.push(f); } }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  Object.assign(window, { readFrames: () => frames.splice(0), frameNow: now });
}
```

- **Load:** every recorded frame must equal the final frame. Wrong frames = frames that differ.
- **Move (click, Back, link):** read the frame before acting; after settling (1.5 s), every frame must be either the page you left or exactly the final frame.
- Write one test per move the change touches, run on every device context, and assert `wrong == []` across all moves at once so one failure shows them all.
- Seed a fault that brings the symptom back (read the preference after hydration, set `staleTime: 0`, drop the loader) and see the test **red** before trusting it.

Variants used for other symptoms:

- **Glides:** each frame, scan `document.getAnimations()` for `KeyframeEffect.pseudoElement` matching `::view-transition-group(name)`; assert the set forward and Back, and an empty set under reduced motion and with `startViewTransition` deleted.
- **Entrance replays:** count `CSSAnimation` by `animationName` on load and reload.
- **Press:** count frames from a capturing `pointerdown` to the first frame whose computed style shows the pressed value; expect 1. After release, expect not held and the style cleared.
- **Reads:** count server function requests while scrolling, hovering, then tapping; for example `[0, 1, 1, 1]`. Count requests to download routes; expect none.
- **Streaming:** characters visible per frame (most in one frame, number of steps), scroll distance from the end, layout shift during the stream, and an accessibility snapshot of the status region every 40 ms (one change per paragraph).

## Raw HTML equals hydrated DOM

For each server-rendered page: fetch the page's HTML with JavaScript off (or `fetch(location.href)` and parse with `DOMParser`), extract the same state key the frame recorder uses (titles, items, placeholders, preference attributes), and compare it with the live DOM after hydration. Set aside attributes effects set after hydration, and name them. Also count recoverable hydration errors: pass `onRecoverableError` to `hydrateRoot` in a test build, or count the `console.error` calls React makes for them in production, and expect zero ([hydrateRoot](https://react.dev/reference/react-dom/client/hydrateRoot)); production builds print no dev warnings, so silence alone proves nothing. When a change could re-render on hydration, mark a node before hydration and check it is the same node after.

## Lighthouse

```sh
for i in 1 2 3 4 5; do
  npx lighthouse "$URL" --only-categories=performance --output=json --output-path="lh-$i.json" --quiet --chrome-flags="--headless=new"
done
# repeat with --throttling-method=devtools, and with --preset=desktop
```

- Report the **median of 5** for LCP, TBT, CLS and score (five runs are about twice as stable as one, [variability](https://github.com/GoogleChrome/lighthouse/blob/main/docs/variability.md)), baseline beside branch, mobile and desktop, in both throttling methods.
- Simulated throttling (the default) models the load from an unthrottled run; DevTools throttling slows a real load. Desktop with DevTools throttling applies no throttling at all, so read it as an unthrottled run. When they disagree, report both and explain the gap; do not tune to one.
- A page holding an open stream never goes network-quiet; cover it with frames and raw HTML instead, and say so.
- Lighthouse is lab data. Say there is no field data unless real-user metrics exist.

## Interaction latency (lab)

INP proper is the 75th percentile across real page loads; a lab run gives **interaction latency** per control, which predicts it. One tap fires several events (`pointerdown`, `pointerup`, `click`) that share one `interactionId`; keep the longest per interaction.

```ts
const longest = new Map<number, number>();
const keep = (e: PerformanceEventTiming) => {
  if (e.interactionId) longest.set(e.interactionId, Math.max(longest.get(e.interactionId) ?? 0, e.duration));
};
if (PerformanceObserver.supportedEntryTypes.includes("event")) {
  new PerformanceObserver((list) => list.getEntries().forEach((e) => keep(e as PerformanceEventTiming)))
    .observe({ type: "event", buffered: true, durationThreshold: 16 });
  new PerformanceObserver((list) => list.getEntries().forEach((e) => keep(e as PerformanceEventTiming)))
    .observe({ type: "first-input", buffered: true });
}
```

Tap each control at least 10 times on the throttled phone context; report the 75th percentile and max of `longest` per control, baseline beside branch. Event Timing is Baseline since Safari 26.2; feature-detect it as above and fall back to press-to-frame where it is missing. Entries under 16 ms are not reported, so a fast control may show fewer interactions than taps ([INP](https://web.dev/articles/inp)).

## Long Animation Frames (Chromium only)

```ts
new PerformanceObserver((list) => {
  for (const f of list.getEntries() as PerformanceLongAnimationFrameTiming[])
    loaf.push({ duration: f.duration, blocking: f.blockingDuration,
      scripts: f.scripts.map((s) => `${s.invokerType} ${s.invoker} ${Math.round(s.duration)}ms`) });
}).observe({ type: "long-animation-frame", buffered: true });
```

Every long frame gets a named script. Expect none during an animation; a page swap or hydration may appear and is compared with the baseline's same frame. WebKit and Firefox do not expose these entries; use a WebKit trace or frame counts there. For per-frame work during a glide, record a DevTools performance trace and read script, style and layout time per frame (budget 10 ms).

## Back/forward cache

Leave the site (navigate to another origin), press Back, and read `pageshow`'s `persisted`; expect `true`. Playwright's Chromium turns the cache off by default: launch with `ignoreDefaultArgs: ["--disable-back-forward-cache"]`. A restore fires `pageshow`, not `load`, so wait for that (or for `commit`). In Chrome DevTools, Application > Back/forward cache names what blocked it (an in-progress `fetch`, an `unload` listener) ([bfcache](https://web.dev/articles/bfcache)).

## Field data

Lab runs are not field data. When the app has real users who agree to it, report Core Web Vitals with the [`web-vitals`](https://github.com/GoogleChrome/web-vitals) attribution build (INP phases: input delay, processing, presentation) and soft navigations for in-app moves. Without it, say "no field data" in the report.

## Seeded faults

For each committed test, name a fault that should break it, apply it, run, see red, restore, run green. List them in the report as `fault -> tests red`. A test no fault turns red guards nothing.

## Cost against gain

- Client JavaScript: sum gzip bytes of every client chunk, baseline and branch.
- Server response for a server-rendered page: median of 200 requests, 3 rounds.
- Gains: each in the person's terms ("returning to a chat makes no request and paints in its first frame"), marked new or already true.

## Report

1. Budget table: measure, baseline, branch, budget, met.
2. Gains table.
3. Seeded faults.
4. Decisions for the person (taste calls, budget misses to accept or hold).
5. Not proven: real device look, field data, browsers not run, anything only the person can see.
