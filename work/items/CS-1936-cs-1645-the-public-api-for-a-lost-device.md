---
id: CS-1936
title: "CS-1645: the public API for a lost device"
kind: decision
state: done
created: 2026-12-05
project: CS-8
decider: owner
answer: "B: context-restored event (Recommended): an event fires once the replacement's render context is made, with Engine.suspended as its detail; @experimental until CS-1937 is answered"
answered_at: 2026-12-05T19:01:30Z
answered_via: question-tool
answered_by: owner
---

## Question

What does a host get when the GPU device is lost and replaced? As built: Engine.suspended lists what a loss turned off and why; CustomShader.enabled and FeatureStyle.enabled turn them back on; Engine.errors names each world made on the lost device. A style's entry in Engine.suspended holds the style's internal custom shader, not the style.

CS-1645 (branch hitld/CS-1645-device-loss-rebuild, merged with main in d32054cb6b) rebuilds the render context on a replacement device after a lost GPU device, suspends lifted custom shaders and post stages, keeps the host's environment sky, and stops recovering after a second loss within 60 s. Green in merge train TTTTT (full suite) on 2026-12-05 after an Opus review and fix round; Lab parity, models and translucency identical to base.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. As built: Hosts learn of the replacement only through errors, so a host that remakes worlds on the first device-lost error may do it during the rebuild and make stale worlds again.
- B. B. Add a context-restored event: An event fires once the replacement's render context is made, with Engine.suspended as its detail, so hosts know when to remake worlds.
- C. C. As built, @experimental: As A, tagged so it can change without a major bump, as pipelinesReady shipped.

Recommended: B. Add a context-restored event. It closes the rebuild window A leaves to hosts, for one event; mark it @experimental until the behavior question is answered.

If unanswered by 2026-12-09T12:00:00Z: C. As built, @experimental.

## Answer

The owner chose B through the question tool on 2026-12-05. CS-1645 needs a round to add the event.
