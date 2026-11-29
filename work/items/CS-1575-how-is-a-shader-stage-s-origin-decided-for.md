---
id: CS-1575
title: How is a shader stage's origin decided for trustedShaders?
kind: decision
state: done
created: 2026-11-29
project: CS-10
decider: owner
answer: A
answered_at: 2026-11-29T17:21:41.646Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1459's fix round's scoped check found one new Important in the round's own text: `trustedShaders` scopes trust by listed origin, but the fetch seam never checks where a response came from. Redirects, rewrapped transports, proxies, mirror hooks and `data:` URIs could carry a shader past the loop check. How is a stage's origin decided?

Asked by orch-11 in its session with the question tool on 2026-11-29, and recorded by the chief of staff.

## Options and recommendation

- A. Fix the origin rule: a stage's origin is the final URL of every response in it; unknown, opaque or proxied means untrusted; a stage built from mixed fetches is trusted only if every origin is listed; and `data:` takes the naming document's origin. Named tests go in CS-58's row.
- B. Host code only: drop `trustedShaders`.
- C. Merge CS-1459 as partial, and decide later.

## Answer

Recorded in the front matter. The owner chose "Fix the origin rule". It refines CS-1537 D.

## Note (2026-11-29, superseded in part)

The owner's answer in CS-1594 ("Merge, defer content trust") moves `trustedShaders` and this origin rule out of CS-1459's design into CS-1587, which carries them.
