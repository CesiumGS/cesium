---
id: CS-1408
title: How do cold-start measurements get a quiet machine while executors run?
kind: decision
state: done
created: 2026-11-25
project: CS-389
decider: owner
answer: C
answered_at: 2026-11-25T21:29:49.977Z
answered_via: question-tool
answered_by: owner
---

## Question

Cold-start measurements can't get a quiet machine while 7 to 8 executors run. CS-553's re-queued cold-start waited about 3 hours for quiet, ran with "busy machine" warnings on all 10 runs, and gave no verdict ("no scene measured by both engines"). The quiet rule (CS-1179) reads our own load correctly; our load is the problem, about 5 cores of foreground CPU and 35% GPU. How should cold-starts get their quiet?

## Options and recommendation

- A. A drain window: when a cold-start waits, no new executor or gate starts, running steps finish, and executors idle until it runs, with a cap on how long a drain lasts.
- B. A scheduled window: cold-starts queue and run together at a daily time the owner names, with executors paused.
- C. Loosen the bars: set this machine's quiet bars higher and accept noisier cold-start numbers, stated as such.

Recommended: A.

## Answer

Recorded in the front matter (`answer:`, `answered_by`, `answered_at`). The owner chose C. Cold-start results measured under the higher bars say so in their verdicts.
