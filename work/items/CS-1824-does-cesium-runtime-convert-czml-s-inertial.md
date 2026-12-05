---
id: CS-1824
title: "Does cesium-runtime convert CZML's inertial positions?"
kind: decision
state: done
created: 2026-12-05
project: CS-1648
decider: owner
answer: "Convert; embed everything: the runtime converts by IAU 2006/2000A and embeds Earth orientation, leap seconds and the series, refreshed at each runtime release"
answered_at: 2026-12-05T07:26:40Z
answered_via: question-tool
answered_by: owner
---

## Question

CZML positions may be inertial. Does the runtime convert them, with Earth orientation and leap seconds, or hand them over as they are? (11.4) Source: `docs/design/cesium-runtime-shared-math.md` (CS-1783, on main), section 11.

## Options

- A. Hand them over, tagged inertial.
- B. Convert in the runtime with host-passed tables.
- C. Convert with 1.x's XYS tables.

## Answer (the owner, 2026-12-05)

Asked first: "How large are the tables? Worth embedding in the runtime so everyone is consistent?" Told the sizes (leap seconds 1.4 KB, the series tens of KB, Earth orientation 2.3 MB as text or a few hundred KB packed) and that the catch is freshness (EOP updates weekly), the owner chose "Convert; embed everything": the runtime converts by IAU 2006/2000A, ported from @cesium/frames, with Earth orientation, leap seconds and the series embedded and refreshed at each runtime release. Accuracy drifts between releases, and times past the snapshot's predictions are refused, as @cesium/frames does.
