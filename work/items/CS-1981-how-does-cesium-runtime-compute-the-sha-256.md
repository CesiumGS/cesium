---
id: CS-1981
title: How does cesium-runtime compute the SHA-256 hash that names the default ephemeris package?
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "A: sha2 crate"
answered_at: 2026-12-06T01:28:56Z
answered_via: question-tool
answered_by: owner
---

## Question

## Options and recommendation

## Answer

The owner, 2026-12-05, through the question tool: "A: sha2 crate". cesium-runtime hashes the ephemeris package with RustCrypto's sha2 crate.
