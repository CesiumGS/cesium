---
id: CS-1569
title: "Merge CS-848 as partial: render features in named slots, contained by their world, with no user Slang on the public registration"
kind: decision
state: done
created: 2026-11-29
project: CS-191
decider: owner
answer: "A. A. Merge it as partial: It joins the next merge train; the item stays in progress for rows 1 and 5."
answered_at: 2026-11-29T17:07:49.908Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-848 into main as partial? Content modules register render passes in named slots of a world: rows are routed by each feature's custom sink, features are contained by their world and end with it newest first (a feature whose dispose throws is reported and the rest still end), registration needs a live world of this engine on a WebGPU device, the registries live in the world's slot, and ids and rays are callbacks. The public registration refuses a CustomShader compiled from Slang in the page; WGSL the page produced itself passes through the shader seam's validation (your CS-1458 and CS-1460).

Run past your pause at your word ('Yes, all six'), carrying CS-1049's Appendix D row 2. Partial: CS-1049's rows 1 (CS-1511, the shared containment) and 5 (CS-1512, the annotation format) aren't built; it leaves named seams for both (World.contain and RENDER_FEATURE_INLETS), each about ten lines and replaceable, and its item stays in progress. The ground and overlay slots are still refused and casts don't call a ray adapter, as before. Its scoped check found no new Important; a Minors pass fixed the published Engine.sources losing its doc and @experimental tag (api/surface.txt unchanged), World.destroy continuing past a throwing child, a re-entrant create, a custom sink's put waking an on-demand engine, and two test gaps, with mutations shown failing. The Slang fence tags the shader object, not its WGSL, so a page can rewrap the output; it's documented as a provenance fence, not a trust boundary (the WGSL is validated either way), for CS-1459 to settle. Checked by the orchestrator on the replay (a squash onto main; one conflict in the thread protocol's member list, both kept).

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it as partial: It joins the next merge train; the item stays in progress for rows 1 and 5.
- B. B. Hold it: Nothing merges until CS-1511 and CS-1512 are built.

Recommended: A. Merge it as partial. Row 2 is built and checked, and its seams for rows 1 and 5 are small and named.

If unanswered by 2026-12-01T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
