# Vocabulary

The terms this skill uses, each defined once.

- **Seam:** a place where behaviour can change without editing there; codebase-design owns the term. The public seam is the one a test crosses. _Avoid_: boundary, substitution point.
- **Oracle:** whatever decides the expected result. See also Characterization test.
- **Test double:** any object used in place of a real collaborator. _Avoid_: stand-in.
- **Stub:** a kind of Test double that supplies canned answers. It is input only: assert on what leaves the process instead.
- **Fake:** a kind of Test double with a working but simpler implementation.
- **Spy:** a kind of Test double that records its calls for the test to check afterwards.
- **Mock:** a kind of Test double told which calls to expect, which checks them itself.
- **Hermetic:** depends on nothing outside itself. A temporary folder the test creates and removes counts as inside.
- **Flaky:** passes and fails on the same code.
- **Fault seeding:** adding a known defect to show a test catches it; the brief's Red line and Steer's Prove red step use it. See also Planted fault and Mutation testing.
- **Planted fault:** a seeded fault kept as a record in the repository, so the suite keeps proving it catches it. See also Fault seeding.
- **Mutation testing:** generating many small defects and measuring the share the tests catch (the mutation score). See also Fault seeding.
- **Structure-insensitive:** the result changes only when behaviour changes; the opposite of implementation-coupled.
- **Fitness function:** an automated check that a design rule still holds. A gate is a kind of fitness function that blocks a change.
- **Positive control:** proof that an input can change the result, before claiming it does not.
- **Volatile dependency:** input and output (files, network, processes), the clock, randomness or the environment. Inject it from the wiring point, the one place the program is assembled. Files are volatile, so inject them; a test still uses files only your program reads for real and replaces files others read: see also Managed dependency and Unmanaged dependency. _Avoid_: composition root (the book's name for the wiring point).
- **Managed dependency:** one only your program reads; use it for real. See also Unmanaged dependency and Volatile dependency.
- **Unmanaged dependency:** one others observe; replace it and assert what leaves. See also Managed dependency and Volatile dependency.
- **Humble object:** a thin shell with no logic around a pure, testable core.
- **Characterization test:** a test that records current behaviour before a change; its oracle is today's behaviour. See also Oracle.
