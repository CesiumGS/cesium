---
id: CS-1176
title: Translucency's moments order layers by distance along each pixel's ray from its start
kind: work
state: planned
created: 2026-11-23
project: CS-188
needs: [CS-1117, CS-218]
---

> **Proposal** (CS-686). Source: CS-1117's review, via orch-11. Why now: orthographic cameras (CS-1160) put the ray's start behind the camera's position, so layers either side of that position tie or sort in the wrong order. Rough size: small. Decider: owner. Filed: 2026-11-23.

## Done when

- The moments pass orders layers by distance along each pixel's ray from the ray's start, not from the camera's position.
- Perspective images are unchanged (parity suite against the previous commit).
- A test with an orthographic camera and translucent layers either side of the camera's position orders them correctly, with a mutation that restores the old distance.

Needs CS-218 since 2026-11-30, from a pass over alpha.1's dependencies the owner asked for: Its test needs an orthographic camera with layers either side of the camera position, built by CS-218's constructor.

## Note (2026-12-05, committed)

Committed into CS-1160 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
