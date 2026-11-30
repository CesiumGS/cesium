---
id: CS-1587
title: "Design: shader trust for fetched content, carried from the fetch provider to the sink"
kind: work
state: planned
created: 2026-11-29
project: CS-10
needs: [CS-1585, CS-1459]
---

> **Planned** from CS-1459's deferral round, relayed by orch-11 on 2026-11-29, under the owner's answer in CS-1594 ("Merge, defer content trust").

In CS-1459's design, fetched content never lifts the shader loop check: only the host's own code does, under `EngineOptions.allowUnboundedLoops` and F5. Trust for fetched content (`trustedShaders`, CS-1537 D and CS-1575) moves here. The engine tags a stage by how it enters: text the application passes in is host code it vouches for; a style or shader the engine loads from a URL is content.

## Done when

- A design note says how trust for fetched shader and style content would be carried from the fetch provider to the sink, so that no source can state its own origin: the provider's provenance, the byte layer, worker replies, and what survives the trust boundary's copy into plain data.
- It starts from `docs/design/wgsl-input.md` section 4.6, which keeps the four rounds' findings (among them the engine-held handle table) as inputs, and from CS-1585's fetch seam.
- It ends in options for the owner, including not trusting fetched content at all.

Scope note (2026-11-30): The owner, 2026-11-30, answered A on CS-1671: content and third-party styling is declarative only; Slang and WGSL are for trusted code (engine authoring, a host application's own custom shaders). So fetched content carries no shader code for styling; this design's question narrows to refusing shader code that content tries to carry, and to anything content may still reference.
