---
id: CS-1382
title: "Merge CS-145, the fetch layer: three timers, structured failures, isCancel"
kind: decision
state: done
created: 2026-11-25
project: CS-16
decider: owner
answer: "A. A. Merge it: It joins the next batch, merging with merge-item.sh once the batch's full suite passes. CS-146, CS-147 and CS-150 build on its failures and timers."
answered_at: 2026-11-25T20:45:59.844Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-145 into main? Every tile and tileset JSON request the engine makes itself times out instead of waiting forever (15 s to headers, 10 s between body chunks, and a whole-body deadline from its stated size), and a failure says what went wrong (network, timeout with its phase, HTTP status with Retry-After, decode), with cancel never taken for a timeout.

FetchBytes runs the three timers and reads the body with a length check where the length can be trusted (a visible identity Content-Encoding, or same-origin with none visible). Failures are structured (fetchFailure.ts: FetchError, failureOf, isCancel, requireOk, failedReply) and reach Jobs' replies from the content worker, the sky pack and the glTF parse; no URL or response text reaches an error message (tested). Reviews: Opus found 2 Importants (the worker's failure path untested; a compressed or cross-origin body that decodes shorter than its stated length failed as network), fixed in one round; a scoped Opus check found no new Important, and a last round ran the mutations (15, all killed, one after a new same-turn race test) and the repo-wide type checks (pass). A Dyno streaming verdict couldn't be produced: every ion-backed scene failed on both engines because Dyno's ion token setting is empty, and there's no 2.0 baseline at the base, so the cost of assembling worker requests on the page is unmeasured (setting the token is the owner's). Merge note: CS-810 rewrites the same lines in io/worker.ts; whichever lands second keeps requireOk at the terrain and imagery status checks and failedReply in the catch, and contentWorkerFailures.test.ts fails if a resolution drops either. Follow-ups sent: an overall fetchTile deadline, structured failures in registered decoders, a timer on CS-150's credential renewal, the main-thread one-off fetches, and the tileset JSON parse for CS-87. Handbook: the ion tab says every engine tile and tileset JSON request is timed. Changeset: @cesium/core patch. No owner paths. Checked by the orchestrator on the replay cc1b7a2edc (changed lines identical to the branch's). Under your batch rule, the full suite runs once on the batch before any merge. Cheap gates pass; the related tests' only failures alone were the two known data-test load timeouts (frameCatalog's daily stand-in at 120 s, dish-tracks at 60 s) at load 130, which pass when the load falls; the batch's test:data reruns them.

Rule basis: security. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch, merging with merge-item.sh once the batch's full suite passes. CS-146, CS-147 and CS-150 build on its failures and timers.
- B. B. Hold it: Nothing merges; engine requests can still wait forever, and failures stay untyped.

Recommended: A. Merge it. It meets the done-when, both Importants are closed with tests that fail under mutation, and the missing Dyno verdict is a token setting, not the change.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
