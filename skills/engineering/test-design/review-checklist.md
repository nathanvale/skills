# Review checklist

Walk each decision under Decide in [SKILL.md](SKILL.md) as one line, then each line below. Check every test against each line, not only the first match; a line can hold several findings. Name every line with all its findings, or clean.

- `check.tautological` **Tautological:** the expected value is computed the way the code computes it, so the test cannot disagree with the code.
- `check.implementation-coupled` **Implementation-coupled:** the test breaks on a refactor that changed no behaviour. For an agent-facing tool, the exact error message is the contract, not an implementation detail.
- `check.unproven-sensitivity` **Unproven sensitivity:** nobody has seen the test fail.
- `check.two-claims` **Two claims, one test:** a test that proves unrelated behaviours, so a red run does not name which one broke; split it by claim.
- `check.timing-by-luck` **Timing by luck:** an assertion on elapsed time measured from outside the work, or a sleep standing in for an event.
- `check.hidden-layer` **Hidden layer:** a lower layer's pass reported as proof at the public seam.
- `check.silent-zero` **Silent zero:** a selector, scan or list that found nothing and passed; a missing input read as empty; a required test skipped quietly.
- `check.test-only-accessor` **Test-only accessor:** production code that exposes state or a method only so a test can reach it; test through a public seam or inject the dependency.
- `check.leaking-override` **Leaking override:** a test that overwrites a shared module-level clock or provider, or a test-only setter on any state, instead of passing one in.
- `check.faking-code-under-test` **Faking the code under test:** a subclass that overrides part of the thing being tested.
- `check.masked-guard` **Masked guard:** a list of bad values that one earlier guard (choices, type, length) refuses first, asserted only as refused, so the guards the list seems to target never run.
- `check.unproved` **Unproved:** what the tests leave unproved, such as platforms, skipped cases or hosted systems; name it in every review.
