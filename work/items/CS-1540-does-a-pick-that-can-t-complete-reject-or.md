---
id: CS-1540
title: Does a pick that can't complete reject or resolve?
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: A
answered_at: 2026-11-29T16:26:39.005Z
answered_via: question-tool
answered_by: owner
---

## Question

When a pick can't complete, does it reject or resolve? CS-1049's lifetime rule 1 says a call in flight when its container ends rejects with an AbortError, while CS-1499 and CS-1501 list canceled and view removed as reasons on an empty answer.

Raised by CS-1503's picking design, relayed by orch-11 on 2026-11-29, and asked by the chief of staff with the question tool.

## Options and recommendation

- A. Only the caller's own signal rejects, with its reason, as `fetch` does. Everything else (superseded, view disabled or removed, no world, engine ended) resolves with a reason, and the lifetime design states the exception.
- B. An aborted signal, a removed view and the engine's end reject with an AbortError naming why.
- C. Everything resolves with a reason.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Own abort rejects (Recommended)".
