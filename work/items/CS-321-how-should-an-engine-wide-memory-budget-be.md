---
id: CS-321
title: How should an engine-wide memory budget be sized without a VRAM query?
kind: decision
state: done
created: 2026-11-13
project: CS-194
decider: owner
answer: 'An application hint, and only it (the owner: "Adopt host-owned"): one documented, conservative default byte budget with no device guessing; the host sets the bytes and the engine never resizes them; at the budget the engine stops refining, draws coarser tiles and view.support says so; an out-of-memory error is a notice and changes nothing; CS-322 picks the default by measuring typical scenes in Dyno'
answered_at: 2026-11-30T20:50:04.073Z
answered_via: question-tool
answered_by: owner
---

## Question

Budgets are per tileset today. Source: `docs/design/tile-selection-and-memory.md`, "Memory management (open design question)"; `docs/history/m2-progress.md`.

## Options and recommendation

- **Adaptive signals:** allocation failures, frame time, device loss.
- **Platform heuristics:** integrated against discrete.
- **An application hint.**

The source recommends starting conservative and growing while there are no failures.

## Answer

Open.

## How the owner got there (2026-11-30)

Walked through in the main session. The owner asked whether adapting to the device-loss ceiling would hitch (it would: device loss drops every GPU resource), how other WebGPU engines do it (none queries or probes video memory; three.js leaves memory to the app, 3DTilesRendererJS and CesiumJS 1.x use a fixed byte cap the app sets, Unity and Unreal a configured pool), and whether a device tier would leak to developers (it would be fragile both ways). The owner: "giving control to the host over memory allocation size is the right approach here, they might want to reserve VRAM for other stuff too, and all of this automatic arena resizing smells bad to me."
