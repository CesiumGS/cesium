---
id: CS-1937
title: "CS-1645: what draws after a lost device, and whether CS-58 waits for it"
kind: decision
state: done
created: 2026-12-05
project: CS-8
decider: owner
answer: "B: engine restores (Recommended): tilesets and the Globe restart in place on the replacement device, host meshes are dropped and the host adds them again, the Viewer remakes its own worlds; CS-58 needs it first"
answered_at: 2026-12-06T00:10:17Z
answered_via: question-tool
answered_by: owner
---

## Question

After a lost device, worlds made before the loss aren't drawn or picked until the host makes their content again in a new world; the Viewer in packages/ui doesn't do that, so a Viewer page draws nothing after a loss. Should the engine restore what it owns, and does CS-58 (lifting the shader loop check) need that first? docs/design/wgsl-input.md section 4.5 starts from the premise that a hang under the lift must not leave the engine dead.

CS-1645 (branch hitld/CS-1645-device-loss-rebuild, merged with main in d32054cb6b) rebuilds the render context on a replacement device after a lost GPU device, suspends lifted custom shaders and post stages, keeps the host's environment sky, and stops recovering after a second loss within 60 s. Green in merge train TTTTT (full suite) on 2026-12-05 after an Opus review and fix round; Lab parity, models and translucency identical to base.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. As built: Every old world stays dark, the Globe included, until the host acts; CS-58 can go ahead.
- B. B. The engine restores what it owns: Tilesets and the Globe restart in place on the replacement; host meshes are dropped and the host adds them again; the Viewer remakes its own worlds. This is most of the follow-up item (kind work, CS-8, proposed until this is answered), and CS-58 needs it first.

Recommended: B. The engine restores what it owns. Under A a Viewer page is dark after one loss, which section 4.5 rules out for the lift.

If unanswered by 2026-12-09T12:00:00Z: A. As built.

## Answer

The owner chose B through the question tool on 2026-12-05. The follow-up item in CS-8 is committed, and CS-58 needs it.
