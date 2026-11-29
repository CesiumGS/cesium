---
id: CS-1503
title: "Design: the pick query service, one draw-slot ID space and an encode-only renderer seam, on both backends"
kind: work
state: done
created: 2026-11-28
project: CS-191
needs: [CS-1497]
claimed_by: orch-11-CS-1503
touches: [docs/design, handbook/src/tabs]
---

> **Committed by the owner (2026-11-29)** through CS-1497 (restructure), CS-1499 (promise plus picker API), CS-1500 (a small window on demand) and CS-1501 (settle at once). CS-1498 holds CS-1442 until this lands. Source: orch-11's picking design and picking map.

## Done when

- **A design note** in `docs/design/`, with a plan in steps, covering:
  - **the pick query service** in the scene tier: one owner of each pick's lifecycle (queued, bound to a tick, encoded, mapping, then resolved, failed or canceled), held in the pending-operations registry (CS-1469), served a few a tick with latest-wins, and the only thing that settles a pick;
  - **picks answer about a tick:** each resolves against its tick's draw table, so a draw unloaded before the readback maps still resolves or reports that it's gone;
  - **one ID space:** a draw-slot allocator owned by the world, reusing freed slots with generations, replacing `nextFeatureId` and the identity table's separate ranges (CS-1472, CS-1475). Identity is computed for the one hit only;
  - **an encode-only renderer seam,** for example `RenderDevice.encodePicks(requests, tick)`, on WebGPU and WebGL 2. Readback buffers stay in the renderer's tier and are destroyed only through `destroyGpu`;
  - **the ID pass (CS-1500):** a small window redrawn on demand with wide IDs, folding in today's domain pass, with a Dyno measurement planned of a pick's latency and the per-tick cost against today's;
  - **the host API (CS-1499):** `view.pick(x, y, { signal })` in CSS pixels, a latest-wins picker for hover, drill and rectangle picks as batch variants, and a reason on every empty answer;
  - **disabled and removed views (CS-1501):** settle at once, with a reason;
  - **one rule for which hit wins,** shared by GPU picks, rays, snapping and measurement, with CPU geometry as a second backend for refinement and headless use;
  - **what folds in:** CS-1064, CS-1469's pick part, CS-1472, CS-1475, CS-40, CS-669, CS-961, CS-1442 (held by CS-1498) and its three Minors. Each gets a disposition.
- **Decisions for the owner** come back as decision items.
- **The handbook tab** that describes picking is updated in the same change.

## Note (2026-11-29, from a host)

- **Pickable separate from opacity.** Items with opacity below 1 (`SceneItemOptions.opacity`) aren't picked today, but a host picks translucent contents in its current product. The design adds a pickable option separate from opacity, and draws translucent items' IDs in the small window (CS-1500).
- **Identity:** a pick names the content and the transform node it hangs under (CS-1518), with the host's own key on each item (CS-1441).
