---
id: CS-790
title: A Lab parity page draws through a compiled curvilinear route, so the route compiler's changes are checked in pixels
kind: work
state: planned
created: 2026-11-21
project: CS-17
needs: [CS-53]
touches: [bench/**, bench/suite/commands/lab.mjs, test]
---

CS-53 moved every transform pass onto the route compiler's IR (then called Cesium IR), with golden fixtures that pin every number bit for bit. One of its done-when bullets, browser parity, couldn't be shown: no parity suite draws through a compiled transform route. Routes compile only under a curvilinear map, and no suite places one. CS-54 and every later route-compiler item will have the same gap.

**Proposal** (CS-686). Source: CS-53's report, relayed by orch-11, 2026-11-21. Why now: it's the only way to see the route compiler's changes in pixels, and CS-54 (routes on both emitters) is next. Rough size: small to medium. Decider: the executor, for the scene. Filed: 2026-11-21.

## Done when

- A Lab parity page places a curvilinear map (exaggeration or UTM) and draws through a compiled route, with both exact and linear normals. `dyno lab --list` lists it.
- Its baseline is taken on main and compared against the previous commit and a base commit, as AGENTS.md asks for rendering changes. Any pixel difference is explained.
- Run on a server of the executor's own, never the owner's 5190 or 5199. Never a bare `npx dyno`.

## Note (2026-11-29, the WGSL restructure)

Re-homed from CS-10 to CS-17 on 2026-11-29 by the WGSL restructure (CS-1458, docs/design/wgsl-input.md §12): it is route-compiler work, and the route compiler keeps its private TypeScript IR (CS-1535 C).

## Note (2026-12-05, committed)

Committed into CS-417 on the owner's word, triaging every waiting proposal: "i think you should go through all of the proposals and flag ones we need to talk about, otherwise we can commit to all of them", and "all of these should be placed in appropriate milestones or with appropriate needs relationships so our whole project tree looks good". Its needs were checked in the same pass.
