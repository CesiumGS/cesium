---
id: CS-1865
title: "CS-1469: do calls cut short by teardown reject with an AbortError, and do calls that used to hang now reject?"
kind: decision
state: done
created: 2026-12-05
project: CS-191
decider: owner
answer: "B: all reject AbortError (Recommended in session), and the calls that used to hang now reject: Accept (Recommended)"
answered_at: 2026-12-05T08:27:28Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1469 (every public asynchronous call settles), relayed by orch-11 on 2026-12-05:

1. On teardown, three calls resolved quietly instead of rejecting: a pick resolved to undefined (CS-1607's rule), a ray cast on a destroyed world resolved with no hits, and a clamp's whenSettled resolved on removal. A: keep them as documented exceptions for alpha.1. B: all three reject with an AbortError, as engine.pipelinesReady does on destroy.
2. Confirm: calls that used to hang now reject: View.readHdr (failed readback, removal, destroy, WebGL 2); Engine.create (device lost mid-start); Tileset3D.queryRays and sampleHeightMostDetailed (destroy); Clamp.whenSettled (destroy). A content worker's error ends it and fails its sibling jobs, and Tileset3D.destroy rejects its pending ray queries.

## Answer (the owner, 2026-12-05)

1. "B: all reject AbortError (Recommended)": one rule for every async call, as for pipelinesReady, so a caller can always tell cancelled from no result. CS-1469 takes one small round for it. Pre-alpha, no host relies on today's behavior.
2. "Accept (Recommended)": a call that rejects can be handled; one that hangs can't.
