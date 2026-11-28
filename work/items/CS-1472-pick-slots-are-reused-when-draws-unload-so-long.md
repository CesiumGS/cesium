---
id: CS-1472
title: Pick slots are reused when draws unload, so long sessions with large feature tables don't wrap the 32-bit ID
kind: work
state: planned
created: 2026-11-27
project: CS-191
---

> **Planned** from CS-1442's review (Important 2: it was there before CS-1442, and doesn't block its merge), relayed by orch-11 on 2026-11-28. The owner asked for CS-1442's fixes now; this one follows it.

Pick slots are never reused: `draws.ts` advances `nextFeatureId += featureCount` for every draw it registers, and nothing returns the range when the draw unloads. A tile whose primitives each declare a large feature table takes millions of slots. In a long session that loads and unloads such tiles, the 32-bit pick ID wraps, and picks then return the wrong feature.

## Done when

- Feature-ID ranges are released when their draw unloads and reused by later draws, for example through a free list of ranges. An ID is never live for two draws at once.
- What a slot costs is proportional to the rows a draw's vertices use, as CS-1442 now stores IDs, not to the table's declared size.
- **A test:** load and unload a synthetic large-table tile many times, past where today's counter would wrap. Every pick still resolves to the right feature, and the counter's high-water mark stays bounded.
- If the ID space can still run out (too many draws live at once), that is reported in `Engine.errors`, never a silent collision.
