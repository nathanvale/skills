---
---

Repository test tooling only: the test runner's leftover scan no longer crashes when a folder it cannot look inside, such as a root-owned `systemd-private-*` folder, appears in the system temp folder during a run. No shipped skill or hook changes.
