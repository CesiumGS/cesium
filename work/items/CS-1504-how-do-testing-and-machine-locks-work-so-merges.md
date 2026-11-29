---
id: CS-1504
title: "How do testing and machine locks work so merges drain: tests once per branch and once per train, no cpu lock, the full suite nightly?"
kind: decision
state: done
created: 2026-11-28
project: CS-199
decider: owner
answer: A
answered_at: 2026-11-29T04:21:12.731Z
answered_via: question-tool
answered_by: owner
---

## Question

How do testing and the machine locks work, so the merge queue drains? Raised by the owner on 2026-11-29: "still feels like we must be testing things like 4 times in a row to get something merged...aren't the executors doing their own testing? ... do they really need to take a cpu lock? seems like we keep deadlocking when we could be making slow forward progress".

Today one branch is tested by its executor, again by reviews, again by its replay's cheap gates, and again by the merge batch's full suite, and every heavy step queues on `cpu-heavy`.

## Options and recommendation

- A. Test once where the code changes, and once where it combines.
  - The executor's affected tests count for the branch.
  - A clean replay runs only type checks, lint and the source-scanning registry tests.
  - Reviews read code.
  - A merge train runs the tests its branches' changes reach together, the always-run set, a smoke test, `test:data` for frames, time or crs, and Lab for rendering.
  - The full suite runs nightly on main and before a release, bisected to a train.
  - No `cpu-heavy` lock for tests, type checks, lint, builds or installs. They run at `nice -n 5` with capped Vitest workers, and merge trains run at normal priority. `gpu`, `benchmark` and `merge-queue` stay. Gate steps are watched for starvation.
  - A test that fails under load but passes alone is quarantined and fixed, not rerun.
- B. Keep today's gates and locks.

Recommended by the chief of staff: A.

## Answer

Recorded in the front matter. The owner's words, on 2026-11-29:

- "Yes, adopt it", to "Adopt the once-per-branch, once-per-train testing and drop cpu-heavy for tests?"
- "and keep an eye out for flaky tests that fail under load, we should fix the test rather than rerun the suite".
- "also make sure the low priority thing doesn't bite us, i could see those processes getting starved". So `nice -n 5` rather than a macOS QoS class, merges at normal priority, and a starvation watch.
- "Yes, do that", to "Move the full suite to nightly, with trains running affected tests only?"

`AGENTS.md`'s testing cadence records the rules. CS-1480 adds the train mode to its gate script, and CS-1489 the nightly full run.
