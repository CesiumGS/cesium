---
id: CS-1594
title: How does shader trust reach fetched content in CS-1459's design?
kind: decision
state: done
created: 2026-11-29
project: CS-10
decider: owner
answer: B
answered_at: 2026-11-29T18:33:52.529Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-1459's design (WGSL as the engine's input) carried CS-1537 D's `trustedShaders` and CS-1575's origin rule, which lift the shader loop check for trusted fetched content. Its trust rounds kept finding the next leg of the same path: first the rule had no carrier (the provider reported the requested URL, not the final one, and the byte layer dropped it); then, once provenance travelled with the bytes, a source could still state an origin itself, since the trust boundary copies what it pushes into plain data and no brand survives.

## Options and recommendation

- A. Provenance with the bytes: the provider attaches the final origin to each result (none when proxied, or when the URL is empty, opaque or null); fetchBytes and worker replies carry it; a source passes it with each stage; no provenance means untrusted.
- B. Merge, defer content trust: fetched content never lifts the loop check in this design; only the host's own code does, under the engine option and F5. `trustedShaders` moves to a later design item, with the rounds' findings kept as inputs.
- C. Host code only, dropping content trust for good.
- D. Engine-held handles now.

## Answer

Recorded in the front matter once answered.

The owner answered twice, in orch-11's session through the question tool, on 2026-11-29: after the second trust round, "Provenance with the bytes (Recommended)" (A); after the fourth, "Merge, defer content trust (Recommended)" (B), which supersedes A. C and D were passed over.

## What follows

CS-1587 designs content trust later. CS-58's rescoped done-when drops `trustedShaders`, the origin rule and the provenance carrier. CS-1575's origin rule is carried by CS-1587. F5 and CS-1029 are unchanged.
