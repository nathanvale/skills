---
"skills": patch
---

test-design's state profile now carries a Time section: give the subject its monotonic clock through a seam it already receives, keep monotonic and wall time on separate seams, pair an injected clock with fake timers when the wait must be skipped, and prove the clock read with a negative control. The profile index now routes clocks and deadlines to it.
