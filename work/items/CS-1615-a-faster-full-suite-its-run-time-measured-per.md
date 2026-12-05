---
id: CS-1615
title: "A faster full suite: its run time measured per project in Dyno, and the heavy walks, programs and fixtures cut or shared"
kind: work
state: done
created: 2026-11-29
project: CS-199
needs: [CS-1494]
claimed_by: orch-11-CS-1615
---

> **Planned** by the owner on 2026-11-29 ("i think both the flake fixes and a faster full suite, two items"). Today's trains ran the same suite in 250 s at moderate load and 616 s at high load, and each train runs it in full (CS-1549).

## Done when

- The suite's wall time is measured per Vitest project (unit, unit-isolated, integration) at a base commit, in Dyno with CS-1494's measurement, and the slowest files are listed with their share.
- The heavy repeated work is cut or shared: one TypeScript program or source walk per run where several files build their own (CS-1533's and CS-1510's files among them), large fixtures generated once, real child processes and builds faked where the process isn't the thing under test.
- Files whose cost is inherent move to the integration project, so the unit projects stay fast.
- The same measurement after the change shows the suite's time at the same load, with both run IDs cited; no test is dropped to get there.

## Note (2026-11-29, one shared program)

From CS-1605's round: the repository scans (seams, importBoundary, publishedTypes and internalMembers) should share one TypeScript program, built once per run. That is this item's "one TypeScript program or source walk per run", and is done here rather than as an item of its own.

## Note (2026-12-03, round 2)

The owner answered the round-2 question on 2026-12-03, through the chief of staff: "Yes, round 2 (Recommended)". The order: make the integration project pass in a snapshot first, then re-measure, then share the programs (importBoundary, handbookData, packedChecks) and make the fixtures once.

Why integration gave no data on the night of 2026-11-30: its repetitions ran in a snapshot of a commit, which is not built. importBoundary's two tests that read each package's `dist` ("needs `npm run build`") failed, so the repetition was flagged and got no wall time. The cause is a missing build output, not a test that reads the live repository. `dyno suite tests --build` (round 1) builds each snapshot first; the integration project then passes in a snapshot (85 files, 0 failed).

## Result (2026-12-04, round 2)

Why integration still gave no data once the build was there: its `dynoCli` test spread `process.env` into the commands it runs, and a measurement sets `DYNO_MEASUREMENT`, `DYNO_VIA` and `DYNO_CALLER` for Vitest, so the test's fake measurement acted as the real one and failed, in every repetition, in both configurations. It clears the three now. A leak of a measurement's own environment into a test, not a read of the live repository.

Measured in Dyno, run `2026-12-04T21-49-14-802Z-mac-apple` (measurement `m-2026-12-04T21-19-58-101Z-1319`): five repetitions, `--build`, 4 workers, at nice 5, on a loaded machine (other runs were queued around it). Before is main merged into the branch plus the `dynoCli` fix (`429262c97d`); after is this branch's tip (`0d69341ce7`). Median wall time per project, with the range of the five:

- unit: 30.1 s (27.2 to 34.0) before, 32.9 s (24.4 to 34.5) after. No change; the change touches this project only by one new small test file, and the spread is wider than the difference.
- unit-isolated: 7.7 s (6.9 to 8.4) before, 7.6 s (6.2 to 8.7) after. No change.
- integration: 101.8 s (81.9 to 109.1) before, 90.3 s (86.3 to 115.8) after, about 0.89 of before. The ranges overlap, so Dyno's verdict is "marginal; no clear change".

The slowest integration files, median of the repetitions, before and after: `dynoWork` 51 s and 48 s (about half of the wall time, run alone in one worker), `designGlobeLadder` 29 s and 30 s, `projGrids` 22 s and 22 s, `seams` 22 s and 18 s, `publishedConstructors` 19 s and 19 s. The four workers run these side by side, so the wall time is the longest file plus what does not fit beside it; a shared declaration emit saves the work of two of the three emits (about 19 s of one core each) but not the wall time of the file that makes it.

What changed: `publishedConstructors` (a fourth full declaration emit) reads the run's shared one; `importBoundary` parses each source once; `handbookData` reads the API surface, 1.x's source and the tab headers once; `packedChecks` lists, reads and scans each package's sources once. Each of the four kept its tests; planted violations (a `@internal` private constructor on the Viewer, a path import from core into time, a top-level effect in `time` not listed in `sideEffects`, a type error in a 2.0 snippet, an unknown name in a 1.x snippet) fail the same tests with the same messages before and after.

Not done: sharing one TypeScript program across files. Each file runs in a worker of its own, so what a run shares is the emit's result (round 1) and, within one file, parsed sources. Large fixtures generated once per run: not audited past the files above (`importBoundary`, `handbookData`, `packedChecks` read repository sources, which the within-file sharing now reads once). The rest of the cost is `dynoWork` and `designGlobeLadder`, each the work it asserts (real hitld and git processes, a model rebuilt from scratch); a follow-up item can take those.

## CS-1646's c5 baseline (orch-11, 2026-12-04)

CS-1646's c5 holds the full suite, measured in Dyno on the Mac at a train's worker cap, to at most half of CS-1615's starting measurement. That starting measurement is run 2026-12-04T22-54-18-726Z-mac-apple: the full suite (`--targets full`), 4 workers, 5 of 5 repetitions valid. It ran on a measurement-only snapshot, 5f34da7b85: round 1's base ff28fe8f2e plus only the `test/dynoCli.test.ts` environment fix from 0d69341ce7, so that the test passes inside a measurement. Nothing that affects timing differs from ff28fe8f2e. An earlier attempt, run 2026-12-04T22-15-51-300Z-mac-apple, is invalid: every repetition failed on that test, and it ran during a merge train.
