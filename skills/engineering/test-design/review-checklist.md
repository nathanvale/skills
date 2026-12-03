# Review checklist

Walk each decision under Decide in [SKILL.md](SKILL.md) as one line, then each line below. Name every line a finding or clean.

- **Tautological:** the expected value is computed the way the code computes it, so the test cannot disagree with the code.
- **Implementation-coupled:** the test breaks on a refactor that changed no behaviour. For an agent-facing tool, the exact error message is the contract, not an implementation detail.
- **Unproven sensitivity:** nobody has seen the test fail.
- **Timing by luck:** an assertion on elapsed time measured from outside the work, or a sleep standing in for an event.
- **Hidden layer:** a lower layer's pass reported as proof at the public seam.
- **Silent zero:** a selector, scan or list that found nothing and passed; a missing input read as empty; a required test skipped quietly.
- **Test-only accessor:** production code that exposes state or a method only so a test can reach it; test through a public seam or inject the dependency.
- **Leaking override:** a test that overwrites a shared module-level clock or provider, or a test-only setter on any state, instead of passing one in.
- **Faking the code under test:** a subclass that overrides part of the thing being tested.
- **Unproved:** what the tests leave unproved, such as platforms, skipped cases or hosted systems; name it in every review.
