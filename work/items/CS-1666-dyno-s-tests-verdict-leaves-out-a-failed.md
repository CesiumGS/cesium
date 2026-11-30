---
id: CS-1666
title: Dyno's tests verdict leaves out a failed repetition and reports it, instead of dropping the whole run
kind: work
state: planned
created: 2026-11-30
project: CS-199
---

## Done when

- A `tests` run with a failed repetition still gives a verdict from its other repetitions; the failed one is left out and reported beside the verdict (which test failed, in which repetition).
- A test covers a run with one failed repetition in 30.

## Notes

The owner, 2026-11-30, in the question box: "Drop only that rep". Raised by CS-1615's review; CS-1494 made the `tests` run kind. Small; Sonnet.
