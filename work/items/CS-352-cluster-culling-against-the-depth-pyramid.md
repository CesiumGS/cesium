---
id: CS-352
title: Cluster culling against the depth pyramid
kind: work
state: planned
created: 2026-11-13
project: CS-198
---

**Proposal** (CS-686). Source: later, a copy of the follow-up list in `docs/design/investigations-2026-11-13.md`; `docs/design/transforms-and-instancing.md`, "Designed for, built later", made by the 2026-11-13 plan migration. Why now: Nothing committed needs it; no release on the ladder names it. Rough size: medium, a few related changes. Decider: the owner. Filed: 2026-11-13.

## Done when

Meshlets of about 128 triangles culled by frustum, cone and the depth pyramid, with a portable path where subgroups are missing.

Detail: `docs/design/investigations-2026-11-13.md`; `docs/design/transforms-and-instancing.md`, "Designed for, built later".

## Note (2026-12-04, rc.1)

Committed into CS-1770 for 2.0.0-rc.1 on the owner's word, triaging proposals left waiting: "let's add them to the rc.1 release, i want to see them in the roadmap, can reorder their releases as needed once i can read all of them". It stays there until the owner reads it and moves it, and it doesn't start before then.
