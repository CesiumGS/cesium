---
id: CS-614
title: The branch is a clean, modern 2.0 build
kind: milestone
state: done
created: 2026-11-17
project: CS-609
outcome: The branch holds 2.0 alone, built, tested and released by a modern pipeline.
done_when:
  - "c1: The branch holds 2.0 alone, its folders are its packages, and the layer rule is read from package.json."
  - "c2: 2.0 builds, tests and releases on its own build system, CI/CD and release pipeline, as its design says."
  - "c3: The handbook describes the branch as it is: generated project states, the packages, WebGPU first, and pinned runs."
constraints: [CS-611 c1, CS-835 c1, CS-610 c2, CS-612 c2, CS-613 c2, CS-1027 c3]
check: "integration-test a fresh clone: pnpm install --frozen-lockfile && pnpm run build && pnpm test"
check_results: ["pass 2026-12-05 orch-11: fresh git clone of cesium-2.0-webgpu-poc at 64fbb748c7, then pnpm install --frozen-lockfile && pnpm run build && pnpm test, exit 0 in 354 s under one cpu-heavy slot; 587 test files passed and 2 skipped; 9,938 tests passed, 1 expected fail, 19 skipped; checkDeclarations, publint and attw pass for all 8 packages; data tests not run (no FRAMES_DATA in a fresh clone)"]
---

## Done when

Drafted on 2026-12-04 for the owner's review, while the owner shaped alpha.1's milestones in session. The clauses, the check and each constraint's clause are in the front matter.

## Notes

From the owner's release planning on 2026-11-17 (`docs/decisions/2026-11-17-release-plan-and-parity.md`). Release: alpha.1 since 2026-11-21 (it was rc.1). Its items are constraints marked `c?` until shaping links each to a clause.

CS-610 joined on 2026-11-18 (owner, placing committed work that sat in no milestone).

CS-835 (the move into packages) joined on 2026-11-21 from CS-621. The move is part of making the branch a clean 2.0 build, and it breaks the loop the Health view found.
