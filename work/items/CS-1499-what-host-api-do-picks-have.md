---
id: CS-1499
title: What host API do picks have?
kind: decision
state: done
created: 2026-11-28
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T04:00:08.081Z
answered_via: question-tool
answered_by: owner
---

## Question

What host API do picks have?

Raised by orch-11's first-principles picking design (`picking-first-principles.md` in the chief of staff's notes, with the facts in its picking map), from the owner on CS-1442's third round: "seems like we're chasing a patch chain here, take a step back and think about all of this picking stuff from a first principles perspective." Asked by the chief of staff with the question tool on 2026-11-29.

## Options and recommendation

- A. A promise per pick (`view.pick(x, y, { signal })`) with an AbortSignal and CSS pixels in, plus a latest-wins picker handle for hover (`p.at(x, y)` replaces the last request). Drill and rectangle picks are batch variants, and every empty answer carries a reason: nothing there, hidden by a style, view disabled, canceled or gone.
- B. An event stream of pick results per view.
- C. Today's API, adding only an AbortSignal.

Recommended by orch-11: A.

## Answer

Recorded in the front matter. The owner chose "Promise + picker (Recommended)".
