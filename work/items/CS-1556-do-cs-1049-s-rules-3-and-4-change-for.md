---
id: CS-1556
title: Do CS-1049's rules 3 and 4 change for references and pools?
kind: decision
state: done
created: 2026-11-29
project: CS-437
decider: owner
answer: A
answered_at: 2026-11-29T16:47:47.703Z
answered_via: question-tool
answered_by: owner
---

## Question

Should CS-1049's rules 3 and 4 change? Rule 3 says an item whose parent ends doesn't depend on it, but an item the engine made for a reference ends with its parent. Rule 4 says a counted resource ends with its last user's release, which reads as forbidding a cache that keeps a result after its last waiter.

Raised by CS-572's scene-model design (`docs/design/scene-model.md`, "Questions for the owner", on its branch), relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Amend both: rule 3's line is who set the parent handle (the host, or the engine for a reference), and a pool's own retention counts as one use under rule 4.
- B. Leave the rules as written.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Amend both (Recommended)".

`docs/design/lifetime-and-boundary.md` rules 3 and 4 are amended to match.
