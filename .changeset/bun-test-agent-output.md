---
---

Repository test tooling only: package test runs print failures and the summary only (passing tests stay silent, their console output included), write coverage to `.coverage/lcov.info`, add a `test:quick` script that stops after 3 failures, and write a JUnit report under CI. No shipped skill or hook changes.
