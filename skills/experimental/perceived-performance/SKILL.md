---
name: perceived-performance
description: "Make a server-rendered web front end feel instant (TanStack Start, React or Redact with Suspense, TanStack Query): flashes on load or Back, slow taps or navigation, late press feedback, page jumps, slow mutations, bursty streamed replies. Measure first, set a budget, prove with frames and Lighthouse."
---

# Perceived performance

How fast a page *feels* is decided frame by frame: the frame after a tap, the frames between two pages, the frames while a reply streams. Work like a performance engineer holding a contract: **symptom, measure, budget, fix, proof**. No change without a number before and after it.

Leading words used below:

- **Wrong frame:** a painted frame that is neither the page you left nor the page you land on (a greeting, a skeleton, a scroll place, a layout that moves).
- **Budget:** a written limit per metric, set before the change, reported as met or not met.
- **Red:** a test seen failing against a seeded fault before it is trusted.
- **Production build:** the built app served the way users get it. Dev servers run other code and miss edits.

## Diagnose (always first)

1. **Name the symptom** in the person's words and map it to a row of [symptoms.md](symptoms.md). Several symptoms: one row each, fixed and proved one at a time.
2. **Build and serve production** on one port, and the baseline build on another: `main` from a separate worktree, or an untouched copy of the app when there is no repository. Mimic the edge: put gzip in front when a CDN compresses in production. Use a fake world for data (made-up records, stubbed backend, no keys, no network) so runs repeat.
3. **Measure the symptom** with the matching proof from [proofs.md](proofs.md) on the baseline: wrong frames, tap to first frame, press to pressed frame, INP, Long Animation Frames, layout shift. Record the number. A symptom you cannot reproduce in a measurement is not yet a symptom; say so and stop.
4. **Attribute** before fixing: a long frame names its script (Long Animation Frames), a wrong frame names the state that painted it (empty client state, an effect after hydration, a remount, a late measurement).

5. **Know the runtime:** on Redact, or any renderer without time slicing, some React tools behave differently. Read [runtime.md](runtime.md) before reaching for transitions, `useDeferredValue` or `<ViewTransition>`.

Done when every symptom has a baseline number and a named cause.

## Budget

Write the budget table before writing code. Defaults, unless the project sets its own:

| Measure | Budget | Source |
|---|---|---|
| Wrong frames, every load and move | 0 | this skill |
| Press to pressed style | next frame; under 100 ms | response time limits (0.1 s) |
| Tap to the new page's first frame | the data floor (server wait) plus a stated margin | measured baseline |
| Lab interaction latency per control (longest entry per `interactionId`) | 200 ms or less; INP proper is the 75th percentile of field page loads | Core Web Vitals |
| Work per animation frame during a glide | under 10 ms | RAIL |
| Long Animation Frames during an animation | none | Long Animation Frames API |
| Lighthouse LCP, TBT, CLS (median of 5) | no worse than baseline within a stated margin; CLS 0 | performance budget |
| Client JavaScript added (gzip) | stated in bytes, against the gain it buys | performance budget |

The 0.1 s limit is for the **response** (pressed style, the move starting). Page arrival cannot beat the server's own wait: preloading by intent hides only the lead time between intent and click (about 50 to 150 ms on touch, more on hover). Measure the data floor, report it, and offer the options that move it (a cache, a faster read, streaming the slow part into a reserved box) as decisions.

A new dependency gets a cost line (gzip bytes, measured up front) and a gain line (what the person will notice). Put both in the report so the person weighs them; the agent does not.

## Choose and change

Take the fix from the symptom's row in [symptoms.md](symptoms.md); when two fixes meet the budget, take the one that adds less (no new dependency). Change one thing, rebuild production, re-measure. Settle any choice an experiment can settle by prototyping both options and keeping the measured winner (pacing constants, glide duration, `gcTime`, preload delay). Leave taste calls (press depth, motion style) to the person with screenshots or a recording.

## Prove

Every change ships with:

1. **A committed frame test** (kept beside the app and named in the report when there is no repository) that counts wrong frames for the moves it touches, desktop and phone, CPU throttled 4x. It must be **red** on a seeded fault first.
2. **Raw HTML equals hydrated DOM** on every server-rendered page touched, with zero recoverable hydration errors (`onRecoverableError` or its `console.error`).
3. **Lighthouse, median of 5**, simulated and DevTools throttling, mobile and desktop, baseline beside branch.
4. The symptom's own proof (lab interaction latency, LoAF attribution in Chromium, reads counted, characters per frame).
5. **A report**: budget table with met or not met, the gains, the decisions left for the person, and a **not proven** list (real device, field data, browsers not run).

Procedures and code for each are in [proofs.md](proofs.md).

## Guardrails (every change)

- **Reduced motion:** with `prefers-reduced-motion: reduce`, no glides, no scaling, no staggered entrances, no word-by-word reveal; the change lands at once. Put every movement (including a press `scale` and its transition) inside `@media (prefers-reduced-motion: no-preference)`. Test it.
- **WebKit and older browsers:** run WebKit as well as Chromium. Gate view transitions everywhere they start (the router default, each link's and each `navigate`'s `viewTransition` option) on support and reduced motion; gate types with `CSS.supports`; delete `document.startViewTransition` in a test and prove the fallback moves at once with 0 wrong frames. Playwright WebKit cannot paint the new side of a named view-transition group in screenshots, so the look of a morph on Safari needs the real device; list it under not proven.
- **Screen readers:** paced or animated text still reaches assistive technology once, whole: a status region present and empty in the server HTML, updated per finished result or error, never per word or interstitial step. After a page move, focus the new page's heading (`tabIndex={-1}`) once the transition finishes, or at once in the fallback.
- **Download links:** never preload, prerender, hover-test or click a link that downloads a file or spends a quota. Before clicking any link, read its `href` and `download` attribute and tell a file link from a page link. A router `Link` that must not preload gets `preload={false}`. `beforeLoad` runs on every preload, so it holds no side effects and spends nothing. In tests, make download routes return 403 and assert zero requests to them.
- **Layout:** a placeholder that leaves keeps its space (`visibility: hidden`, not `display: none`); CLS stays 0.
- **Back/forward cache:** an open `fetch` stream or `unload` listener can keep a page out of the bfcache. Leave the site, press Back, and check `pageshow` reports `persisted: true`; close streams on `pagehide`.
- **Real device last:** the household or target device (often an iPad on Safari) is the final proof. Ask the person to check what no lab run can show.

## Sources

Terms and the pages that define them: [sources.md](sources.md).
