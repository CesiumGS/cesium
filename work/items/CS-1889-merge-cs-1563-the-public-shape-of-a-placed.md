---
id: CS-1889
title: "Merge CS-1563: the public shape of a placed model's parts and animations"
kind: decision
state: planned
created: 2026-12-05
project: CS-191
decider: owner
---

## Question

Merge CS-1563, and with what public shape? It adds, as experimental API in api/surface.txt: ModelPlacement.parts(): string[]; ModelPlacement.part(path): ModelPart { path, name, matrix, show, tint, opacity, localMatrix(), modelMatrix() }; and ModelPlacement.animations: ModelAnimation[] { name, duration, playing, rate, time, loop, play(), pause(), stop() }, played on the scene clock. It comes to you because it adds public API that hosts will depend on.

Branch hitld/CS-1563-gltf-parts-animation (replay b5f6411bd7), reviewed, green in merge train CCCCC (full suite) on 2026-12-05, and Lab models and parity identical to the base commit (the only differing fields were the machine's load average). scene-model.md items 6 and 8 already propose these names; CS-102 later merges ModelPlacement into the one item kind (SceneItem). Path escaping for node names that contain '/' (they fall back to node[n] today) stays CS-102's. Follow-ups relayed separately: world.add's gltf items get parts and animations too (needs CS-554); removeWorld drops height clamping.

Rule basis: public-commitment. Reversibility: two-way.

## Options and recommendation

- A. A. Merge with these names: Parts and animations ship on ModelPlacement as @experimental and move unchanged onto the one item kind when CS-102 lands.
- B. B. Merge as @internal: A round marks them @internal until CS-102 settles names, path syntax and escaping; hosts can't use alpha.1's model parts or animations yet.
- C. C. Merge with a time offset: As A, but a round replaces the settable time with scene-model.md's literal time offset property.

Recommended: A. Merge with these names. It is what scene-model.md items 6 and 8 propose, the classes are @experimental, and a host needs them to use alpha.1's models.

If unanswered by 2026-12-07T12:00:00Z: B. Merge as @internal.

## Answer

Recorded in the front matter once answered.
