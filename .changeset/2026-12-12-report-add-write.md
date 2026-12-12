---
"skills": patch
---

`report add` now writes each use record inside a state transaction with a `record.write` effect, so its result carries a transaction proof (`SUCCESS_COMPLETED`, or `SUCCESS_RECORDING_OFF` with `record.write` journaled as not needed), and a write that fails after it starts, there or in `report switch`, ends `failed` and `completed` with a handoff instead of a refusal. Recording off by `NATHANVALE_SKILLS_RECORDING=off` now needs a usable state folder: a relative state home refuses `DOMAIN_REPORT_STATE_ROOT_INVALID` and a read-only one refuses `DOMAIN_REPORT_STATE_UNAVAILABLE` (exit 3), where both used to end `SUCCESS_RECORDING_OFF`. The write lock key is now `records/<skill>/<record name>`, so a state home path with a space or other characters outside a state key no longer makes every write contend.
