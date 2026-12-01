---
id: CS-1684
title: Which streamed content may a local recording hold? (virtual-time runs, CS-1629)
kind: decision
state: done
created: 2026-11-30
project: CS-195
decider: owner
answer: "A. A. Licensed copies only: Record only content whose catalog license allows a copy, plus generated and fixture content, until clearing."
answered_at: 2026-12-01T01:08:14Z
answered_via: question-tool
answered_by: owner
---

## Question

Which streamed content may a local recording of network responses hold? docs/design/virtual-time-runs.md (CS-1629, merged) records the responses a scene needs into the setup store outside the repository, never committed, with every token stripped. The handbook's Dyno tab and docs/design/benchmark-suite.md say stream-only content can't be mirrored without clearing, and docs/design/image-regression-in-dyno.md says most ion assets forbid redistributing renders. The design is the same either way; only which recordings exist changes.

From CS-1629's design, 'For the owner'. CS-1680 (recorded networks) builds the capture; which datasets it records waits on this answer.

Rule basis: one-way-door. Reversibility: two-way.

## Options and recommendation

- A. A. Licensed copies only: Record only content whose catalog license allows a copy, plus generated and fixture content, until clearing.
- B. B. Anything the token reads, local only: Record any content the run's token can read, kept on this machine only like a browser cache, never shared.
- C. C. Clear ion's assets first: Clear ion's own assets for recording first; Bing and Google stay live.

Recommended: A. Licensed copies only. It needs no clearing to start and records what can be kept; the rest stays live until cleared.

If unanswered by 2026-12-04T12:00:00Z: A. Licensed copies only.

## Answer

Recorded in the front matter once answered.
