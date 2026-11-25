---
id: CS-1387
title: Merge CS-166 as partial, the ×10 cliff bands found to be skirt shadows
kind: decision
state: done
created: 2026-11-25
project: CS-17
decider: owner
answer: "A. A. Merge it as partial: It joins the next batch; once the batch's full suite passes, the orchestrator merges it with merge-item.sh. CS-166 stays in progress, needing CS-1293, and CS-1292's spike starts from main."
answered_at: 2026-11-25T21:14:00.710Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-166 into main as partial? It finds the cause of the ×10 cliff bands and lands the tools to study them, with no fix: the fix waits for the spike CS-1292 and your decision CS-1293, which CS-166 now needs.

The bands aren't shadow acne: they are shadows of terrain skirts, which the height exaggeration hangs about ten times deeper, just inside steep walls. It lands development-only shadow tuning knobs (scene/shadowTuning.ts, off the public surface, refused by the CLI outside example runs), a cascade-tint debug view, and a fix to the example host's settle rule, which now waits for the scene's terrain and 3D Tiles datasets: before it, example runs settled before their tilesets loaded (CS-1278 reruns them). Every default is unchanged. An Opus review found 3 Importants, all fixed in one round: the skirt switch read a stale shadow block on an engine's first tick and across views (now zero is today's behavior, and each view's cascades read their own block); no comparison against main (the Lab's parity and globe suites, main 8bb3c52cc3 against main merged with CS-166, give identical images, runs 2026-11-24T20-58-15-764Z-apple-metal-3 and 2026-11-24T20-59-35-569Z-apple-metal-3); and measured values in the plan and item (now words with run IDs). On your word, the suite against the base ran at once on a noisy machine (load about 29 on 8 cores), run 2026-11-24T22-34-02-461Z-mac-apple: 7 cells valid, 1 with a warning (×10 Zermatt on the branch didn't settle within the 120 s cap), and no verdict, since example scenes are measured, not judged. It is not a quiet-machine verdict, and its base 37202d9a29 predates the settle fix, so the comparison is between unlike states; the Lab result is the evidence that default rendering is unchanged. A quiet remeasure is a proposal, not a gate. The merge message must leave out measured values that earlier commit messages carry. It shares scenePasses.ts with CS-202, View.ts with CS-121 and CS-202, and RenderContext.ts with CS-972, on different lines. No owner paths. Checked by the orchestrator on the replay f9ac999bc6 (changed lines identical; the replay adds CS-1293 to CS-166's needs). Under your batch rule, the full suite runs once on the batch before any merge.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it as partial: It joins the next batch; once the batch's full suite passes, the orchestrator merges it with merge-item.sh. CS-166 stays in progress, needing CS-1293, and CS-1292's spike starts from main.
- B. B. Hold it: Nothing merges; CS-1292 builds on CS-166's branch, and example runs keep settling early.

Recommended: A. Merge it as partial. Defaults are unchanged by the Lab's evidence, the review's Importants are fixed, and the settle fix makes example runs trustworthy.

If unanswered by 2026-11-27T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
