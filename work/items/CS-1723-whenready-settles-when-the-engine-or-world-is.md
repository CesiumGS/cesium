---
id: CS-1723
title: whenReady settles when the engine or world is destroyed, instead of staying pending
kind: work
state: done
created: 2026-12-01
project: CS-389
claimed_by: orch-11-CS-1723
---

## Done when

- A pending `whenReady` (the world's and the engine's, and any `whenReady` shader swap) settles when the engine, the world or the view it waits on is destroyed. The item decides whether it rejects with a named error ("destroyed before ready") or resolves, says which, and applies it consistently. CS-1719's `engine.pipelinesReady` follows the same rule.
- Nothing is left unhandled: a caller that awaits it after a destroy gets the defined outcome, and no listener or timer outlives the destroy.
- Tests use `test/fakeGpu.ts`: destroy during the first round, during the later round (CS-1711), and with a batch waiting on a later pipeline.
- If the outcome is a public behavior change, the API docs say so, with `npm run surface` if any type changes.

## Notes

From CS-1719's Opus review (2026-12-02): `whenReady` seems to stay pending after a destroy. The owner: "file that followup".

Not decided here: the public pipelines signal itself (CS-1719); which pipelines are deferred (CS-1711).
