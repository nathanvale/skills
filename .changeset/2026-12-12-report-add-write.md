---
"skills": patch
---

`report add` now writes each use record inside a state transaction with a `record.write` effect, so its result carries a transaction proof (`SUCCESS_COMPLETED`, or `SUCCESS_RECORDING_OFF` with `record.write` journaled as not needed), and a write that fails after it starts, there or in `report switch`, ends `failed` and `completed` with a handoff instead of a refusal.
