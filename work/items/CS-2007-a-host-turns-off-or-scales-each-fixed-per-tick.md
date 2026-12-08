---
id: CS-2007
title: A host turns off or scales each fixed per-tick pass, and a mid-size mesh tileset reaches its first image and settles in GPU memory near 1.x's
kind: work
state: planned
created: 2026-12-07
project: CS-198
needs: [CS-1177]
---

> **Planned** by the owner on 2026-12-07: "Plan it". Source: an outside host's measurement, relayed on 2026-12-07 (CS-1177's note of that date has the numbers). Why now: on a mid-size BIM model exported to a mesh tileset (261 tiles, about 100 MB), 2.0 reached its first image in 1.17 s against WebGL's 0.40 s, used 755 MB of GPU-process memory against 467 MB, and paid about 20 ms of GPU time per tick whatever the camera did. A host embedding the engine needs to know which of those costs it can control. Unblocks: hosts that draw CAD and BIM content without the sky, atmosphere or post stages they don't use. Decider: owner. Filed 2026-12-07.

## Done when

- Each fixed per-tick pass CS-1177 finds (the sky and atmosphere, post stages, resolves, and anything else that costs the same on every tick) is listed with its GPU time on that kind of content, and whether a host can turn it off or scale it (resolution, sample count, quality) through the public API today.
- A pass a host can't control and doesn't need for its content gets a public control, or a stated reason why it must run. Turning a pass off leaves the world physically correct (AGENTS.md, "Design").
- Time to the first image on a mid-size mesh tileset is measured stage by stage as a Dyno run (CS-1702's stages), and the largest stages are cut or each filed as its own item.
- GPU memory on the same content is measured by what holds it (render targets, MSAA, buffers, textures, caches), and the largest holders are cut, made host-controllable, or filed as their own items.
- Each change has a before-and-after Dyno run against 1.x on the same content.

## The host's settings (as reported, 2026-12-07)

Match these so the comparison is like with like:

- 1400 × 900 at pixel ratio 1; the canvas follows its CSS box; 2.0's default render scale.
- The background is a color only: no sky, ground, background map, grid or axes. The clear color is the host's background color, inverted through the tonemap.
- 2.0's scene-referred HDR, PBR Neutral tonemapping, sRGB output.
- No MSAA or FXAA setting from the host, so 2.0's defaults at f713629d5d apply (4× MSAA). Glare, exposure and the other observer stages at their defaults. The host adds one display-slot look stage for the background, off whenever the clear color can show it.
- `Engine.create({ renderer: "auto" })` on WebGPU, drawing on demand; headless Chrome on macOS, with vsync and the frame-rate limit off.
- First image: `performance.now()` from opening the content to the first animation frame in which the world reports content drawn. It includes one extra animation frame, because 2.0 draws in the one after the viewport's.
- GPU time per tick: 2.0's own GPU timer; each step runs from the start of its animation frame to `queue.onSubmittedWorkDone()`, one after another.

## Not decided here

- Why 2.0's GPU-paced ticks cost more than 1.x's in general: CS-1177.
- Matched-visuals benchmarking: CS-1182.
