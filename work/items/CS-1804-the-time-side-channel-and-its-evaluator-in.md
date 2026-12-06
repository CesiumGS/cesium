---
id: CS-1804
title: "The time side channel and its evaluator in cesium-runtime: availability, intervals and sampled values with CZML's interpolation and extrapolation, evaluated as columns at a scene time"
kind: work
state: done
created: 2026-12-04
project: CS-1648
needs: [CS-1795, CS-1788]
claimed_by: orch-11-CS-1804
---

> **Source:** CS-1755's design note, `docs/design/outside-sources-in-cesium-runtime.md`, build item 12, rescoped to the owner's answers on 2026-12-05: CS-1787 (one interface, the decoded tile), CS-1788 (all time data in a side channel; writing tiles to files is a non-goal), CS-1789 (Cesium's vector drafts), CS-1790 (imagery and terrain move in stages), CS-1791 (1.x is the second viewer, after CS-1439), CS-1792 (battle-tested crates, each reviewed for security, readers sandboxed), and the one-pipeline direction (3D Tiles and transcoded sources share selection, cache, budget and request queue).

## Done when

- The time side channel is one of the runtime's versioned payload formats (CS-1779): plain columns, no shader code.
- Its evaluator gives availability, interval and sampled values (CZML's interpolation and extrapolation included) as columns at a scene time, for every viewer.
- Tests: a satellite's sampled positions and a feature's availability evaluate as CZML specifies at chosen times.

## Note (2026-12-05, inertial positions)

Until CS-1828 lands, this item's first cut evaluates Earth-fixed values only and refuses inertial ones by name. CZML satellite positions are often given in INERTIAL.
