---
id: CS-1424
title: Merge CS-55, styles move onto Cesium IR, literals as uniforms
kind: decision
state: done
created: 2026-11-25
project: CS-10
decider: owner
answer: "A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes."
answered_at: 2026-11-25T23:45:12.732Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-55 into main? A feature style compiles to Cesium IR, its literals become uniforms (an edit makes no new module or pipeline, and styles with other numbers share one), and evaluate matches 1.x's Cesium3DTileStyle row by row.

The IR emitter writes the style's WGSL with literals in the uniform block (slot s at k{s>>2}, column s&3), bounded at 1024 slots and 250 properties with a fixed refusal; parameters are prefixed so a property can't hide the uniform block; update compares a shape key and refuses a new shape. GPU safety: no loops, constant indices only. Parity: the Lab tileset run with styles is FLIP-identical to base. Reviews: two rounds closed two Importants (unbounded literals; a private copy of the slot read); a scoped Opus check today found no Important. It fits your CS-1400 (IR first): its slots are the IR's uniform literal slots, not between-stage locations, and slotRead is a host-owned read hook that fits CS-1407's 'each consumer chooses its transport'. Notes for CS-1407: FeatureStyle hands IR-emitted WGSL text to CustomShader's wgsl input (removed by CS-1403), so it should hand over IR programs instead; the fragment color still reads properties passed between stages, which CS-1407's per-feature columns would replace. Minors left: the default is still literals 'inline' (your CS-1243 is open, and CS-1400 strengthens its option A); three style types aren't exported (CS-1244); 32 KB of uniforms at the bound exceeds WebGL 2's guaranteed 16 KB. Its earlier check and decision were lost in an orchestrator restart on 2026-11-24, so it waited about 33 hours. Changeset: @cesium/core. Checked by the orchestrator on the replay 05bd64534a (applies on today's main). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next batch and merges with merge-item.sh once the batch's full suite passes.
- B. B. Hold it: Nothing merges; styles keep compiling to text with inline literals.

Recommended: A. Merge it. It meets the done-when, fits CS-1400, and its reviews' Importants are closed.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.

## Note (2026-11-28)

Superseded: the owner closed CS-55 (styles move into cesium-runtime under CS-1458), so this merge answer isn't carried out.
