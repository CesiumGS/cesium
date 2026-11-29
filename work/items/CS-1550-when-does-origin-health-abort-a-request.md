---
id: CS-1550
title: When does origin health abort a request?
kind: decision
state: done
created: 2026-11-29
project: CS-16
decider: owner
answer: A
answered_at: 2026-11-29T16:36:10.516Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-146's body deadline, predicted from past transfer rates, kept breaking: first by comparing decoded against encoded bytes, then under concurrency. When does origin health abort a request?

Raised by orch-11's structural note (`cs146-origin-health-structure.md`), after the owner's "Step back first" on CS-146, on 2026-11-29. Asked by the chief of staff with the question tool.

## Options and recommendation

- A. Abort only on a stall (no bytes for the stall time, learned from observed gaps) and on an adaptive time to first byte with backoff, plus one hard cap. Rate samples only steer the scheduler's window (CS-1520).
- B. Keep the predicted deadline, conservative both ways.
- C. Fixed, generous timeouts.

Recommended: A.

## Answer

Recorded in the front matter. The owner chose "Abort on stalls only (Recommended)". CS-146's next round reworks to it.
