---
id: CS-1377
title: Does @cesium/ion version in lockstep with the other @cesium packages?
kind: decision
state: done
created: 2026-11-25
project: CS-437
decider: owner
answer: A
answered_at: 2026-11-25T16:57:25.181Z
answered_via: question-tool
answered_by: owner
---

## Question

CS-269 moved Cesium ion into its own package, @cesium/ion, behind the umbrella's `./ion` entry. Does @cesium/ion version in lockstep with the other @cesium packages (the changesets fixed group in `.changeset/config.json`), or on its own line? Raised by CS-269's executor, relayed by orch-11 on 2026-11-25 (blast radius: the release pipeline and version semantics; no precedent).

## Options and recommendation

- A. Lockstep: it joins the fixed group, as the README and the package map already say.
- B. Its own line, possibly a 0.x line per CS-681.

Recommended: A.

## Answer

Recorded in the front matter (`answer:`, `answered_by`, `answered_at`).
