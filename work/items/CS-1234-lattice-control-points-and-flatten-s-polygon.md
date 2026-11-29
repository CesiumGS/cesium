---
id: CS-1234
title: Lattice control points and flatten's polygon vertices as tables
kind: work
state: dropped
reason: "Done in CS-56's round (2026-11-29): lattice control points and flatten's polygon vertices now live in tables there."
created: 2026-11-24
project: CS-10
needs: [CS-56]
---

> **Proposal.** Source: CS-56's review, its done-when 4, relayed by orch-11 (2026-11-24). Why now: one pipeline per kind of lattice or polygon, instead of one per instance. Size: medium. Decider: owner. Filed 2026-11-24.

## Done when

- Lattice control points and flatten's polygon vertices are tables, so one pipeline serves every lattice or polygon of a kind, with a test that counts pipelines.
