---
id: CS-1582
title: "The merge process written down: trains, replays, approvals and merge on green"
kind: work
state: planned
created: 2026-11-29
project: CS-199
needs: [CS-1480]
---

> **Planned** by the owner on 2026-11-29 ("yes", to filing an item that writes the merge process down in the repository). Today only the test rule for trains is in `AGENTS.md`; the rest lives in the orchestrator's scripts outside the repository and in the decisions CS-1477, CS-1504, CS-1549 and CS-1567. The upstream request for the same practice in HITLd itself is the owner-approved feedback filed on 2026-11-29.

## Done when

- `AGENTS.md` gains a few lines on what reaches executors: a branch may merge on green with no merge decision, and the criteria; main is merged into waiting branches so conflicts show early; nobody commits to main while a train runs.
- The `work-items` skill's main-session section describes the rest: the replay onto main's tip and its patch check (tracker files left out, context moves tolerated); per-branch cheap gates; how a train stacks replays, leaves out a member that doesn't apply or is held, and runs the rest; the docs-only lane; the freeze, the fast-forward and the bookkeeping after it; approvals keyed by item, not by branch or batch; merge on green; and bisecting a red train.
- It points at CS-1480's gate as the one place the test policy lives, and cites CS-1477, CS-1504, CS-1549 and CS-1567 for each rule.
- It includes the merge-on-green criteria as they stand, the baseline and golden rule among them (CS-980's note).
- It includes CS-1549's 2026-11-29 note: quarantine on main at a second train failure, source scans on the stacked tip before the full suite, and every ready member stacked.
- Both files are owner paths, so it ends in a merge decision.

## Note (2026-11-29, the baseline paths)

orch-11's green-check refuses merge on green for a replay that changes any of these, and files a decision listing them (CS-980's note):

- `test/fixtures/transformGolden/**`;
- any `__snapshots__/` folder or `*.snap` file;
- `handbook/baselines/**`;
- any `baselines.json`;
- any other path containing "golden" or a `baselines/` folder, except test files themselves.

Dyno's image and Lab baselines live in its results store outside the repository, so no replay changes them. A change to how parity is judged (thresholds in `parity/*.ts`) is code, and goes through review.
