---
id: CS-1495
title: Tests that depend on their order within a file pass under the stress lane's --sequence.shuffle
kind: work
state: planned
created: 2026-11-28
project: CS-199
needs: [CS-1478]
---

> **Planned** from CS-1479's report, relayed by orch-11 on 2026-11-28, under CS-1477 (testing in tiers).

Under the stress lane's `--sequence.shuffle`, some tests depend on their order within a file: `curvilinearFit`, `cameraLayer`, `gpuWork` and `earthAnchor`.

## Done when

- Each of those files' tests passes in any order: shared state is reset per test, or set up in each test that needs it.
- The stress lane runs them shuffled, and they pass.
