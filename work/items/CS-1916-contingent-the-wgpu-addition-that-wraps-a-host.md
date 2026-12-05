---
id: CS-1916
title: "Contingent: the wgpu addition that wraps a host's GPUDevice, proposed upstream and carried as a patched pin"
kind: work
state: planned
created: 2026-12-05
project: CS-1648
needs: [CS-1909, CS-1905]
---

> **Source:** CS-1853's design, `docs/design/styling-pipeline.md` (merged 2026-12-05 at e36b19c3e8), relayed by orch-11. Build item 10. Contingent on CS-1905's option A; it stays `proposed` until that's answered.

## Done when

- A wgpu addition wraps a host's `GPUDevice`, its queue and its `GPUBuffer`s on the WebGPU backend.
- It is proposed upstream (wgpu issue 4067) and carried as a patched, exactly pinned dependency, with its own security review under CS-1792, until upstream takes or refuses it.

## Note (2026-12-05)

Planned: the owner answered CS-1905 with A (the host creates the device and hands it in).
