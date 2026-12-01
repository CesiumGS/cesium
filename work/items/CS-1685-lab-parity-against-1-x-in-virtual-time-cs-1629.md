---
id: CS-1685
title: Lab parity against 1.x in virtual time (CS-1629)
kind: decision
state: done
created: 2026-11-30
project: CS-195
decider: owner
answer: "A. A. Cache 1.x's answers: Cache 1.x's settled answers per recording, pinned 1.x version, camera and size, and replay only 2.0 in virtual time."
answered_at: 2026-12-01T01:09:26Z
answered_via: question-tool
answered_by: owner
---

## Question

How do the six Lab suites that run the pinned 1.x in the page (globe, imagery, heights, selection, tileset, models) take part in virtual-time runs? 1.x makes its own requests through Resource and its budgets read getTimestamp, so it can't take the stepped clock or the replay transport without patching the independent oracle.

From CS-1629's design, 'For the owner'. One proposed item for these six suites follows the answer.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Cache 1.x's answers: Cache 1.x's settled answers per recording, pinned 1.x version, camera and size, and replay only 2.0 in virtual time.
- B. B. Real time on the recording: These six stay in real time but read the recording through the Lab's router.
- C. C. Both real time: Both sides run in real time on every run, as today.

Recommended: A. Cache 1.x's answers. It keeps 1.x unpatched as the oracle and makes 2.0's side deterministic.

If unanswered by 2026-12-04T12:00:00Z: C. Both real time.

## Answer

Recorded in the front matter once answered.
