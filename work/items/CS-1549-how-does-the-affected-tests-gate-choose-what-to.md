---
id: CS-1549
title: How does the affected-tests gate choose what to run, and do trains run the full suite?
kind: decision
state: done
created: 2026-11-29
project: CS-199
decider: owner
answer: A
answered_at: 2026-11-29T16:36:02.959Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1480's affected-tests gate decides what to run in three overlapping ways: `vitest related`, hand-kept lists, and the `FRAMES_DATA` flag, which means both "the data store is here" and "select the data tests". Each review found two of them disagreeing. Measured: `vitest related` over core files reaches nearly the whole suite, and the full suite takes 5 to 8 minutes (train Z's took 5). How should the gate choose, and do trains run the full suite?

Raised by orch-11's structural note (`cs1480-gate-structure.md`), after the owner's "Step back first" on CS-1480, on 2026-11-29. Asked by the chief of staff with the question tool.

## Options and recommendation

- A. Selection for commits only: `vitest related` plus a detector that finds source-scanning tests, by project, with the data project chosen by a path rule and never a flag. Trains run the full suite without data tests, plus `test:data` when frames, time or crs change, and Lab for rendering. This changes CS-1504's "trains stop running the full suite", on the measurement.
- B. A second round on today's design, for the `FRAMES_DATA` line.
- C. No gate: commits run focused tests, and trains run the full suite.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Select for commits only (Recommended)". It amends CS-1504: trains run the full suite, without data tests unless frames, time or crs change. `AGENTS.md`'s train bullet changes to match.

## Note (2026-11-29, faster trains)

The owner, 2026-11-29, through the question tool, after asking what makes trains slow (every suite from DD to II came back red on load flakes; two members failed whole-repository scans only once stacked; the suite ran 250 s to 616 s with load):

- "A: quarantine on main (Recommended)": a test that fails its second train and passes alone goes into the quarantine at once, in a small commit on main; its item still fixes it and takes it out.
- "B: scans first, then suite": each train runs the source-scanning tests on the stacked tip first and the full suite only if they pass; a member that fails them is left out.
- "C: stack everything ready": each train takes every replay-ready member.

Upstream: the owner-approved hitld feedback of the same day.
