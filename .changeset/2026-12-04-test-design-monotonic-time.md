---
"skills": patch
---

test-design now carries monotonic time guidance in its situations table and clock lesson: give the code its monotonic clock through a seam it already receives, keep monotonic and wall time on separate seams, pair an injected clock with fake timers when the wait must be skipped, and prove the clock read with a negative control.
