---
id: CS-1709
title: The world's b-rep draw path goes behind a seam, so a page without b-reps loads none of it
kind: work
state: planned
created: 2026-12-01
project: CS-191
needs: [CS-1708]
---

**Proposal** (CS-686). Source: CS-765's executor, 2026-12-01: once core's optional subsystems move to entries of their own (CS-1708 A), the world's b-rep draw path (`packages/core/src/scene/world/brep.ts`) still loads with the core. Why now: the owner wants startup fixed as soon as possible. Rough size: medium. Decider: the owner. Filed: 2026-12-01. Contingent on CS-1708's answer.

## Done when

- The world reaches its b-rep drawing through a seam, so the core entry's module list (the test CS-765 adds) holds none of `scene/world/brep.ts` or what it imports, and a page that adds a b-rep loads them then.
- The b-rep examples and the parity suites match the previous commit, and Dyno's coldstart measures module load before and after, with run IDs.

Not decided here: the entries' names and shape (CS-1708).

CS-1708 was answered A (split entries) on 2026-12-01, so this proposal is ready for the owner to commit or drop.

Committed by the owner on 2026-12-02 ("Commit CS-1709").
