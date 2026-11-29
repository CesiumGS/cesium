---
id: CS-1533
title: "Tests that compile TypeScript programs or walk the source pass under load: seams, handbookData, importBoundary and packedChecks"
kind: work
state: planned
created: 2026-11-29
project: CS-199
needs: [CS-1478]
---

> **Planned** from orch-11's gate runs on 2026-11-29, under CS-1504 (the owner: "we should fix the test rather than rerun the suite").

Under load, tests that build TypeScript programs or walk the source time out, with no assertion failing:

- `seams`: "DrawArguments.slotOf" and "the ray seam", hooks over 60 s;
- `handbookData`: "compiles the 2.0 snippets" (120 s) and "gives every tab a header" (30 s);
- `importBoundary`: "the time controls reach time without frames" (240 s) and "each package publishes only names it declares" (30 s);
- `packedChecks`: its sideEffects test (30 s).

CS-1510 (`internalMembers`) is the same kind.

## Done when

- Each builds its program or walks the source once per file, shared between its tests, not once per test.
- Its limits are generous hang guards sized for load, or the heavy ones move to the integration project (CS-1479).
- All pass shuffled and under the stress lane.

## Note (2026-11-29, from the flake sweep)

CS-1605's sweep quarantined this item's files (source walks and TypeScript programs with limits near their loaded run time). Share one program or walk per file, and move the heavy ones to the integration project; CS-1615 (a faster full suite) takes the same direction across the suite.
