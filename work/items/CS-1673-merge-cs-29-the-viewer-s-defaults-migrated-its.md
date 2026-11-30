---
id: CS-1673
title: Merge CS-29, the Viewer's defaults migrated (its snapshot follows your CS-1246 B)
kind: decision
state: done
created: 2026-11-30
project: CS-8
decider: owner
answer: "A. A. Merge it: It joins the next train and merges if green; CS-29 is done."
answered_at: 2026-11-30T20:40:15.118Z
answered_via: question-tool
answered_by: owner
---

## Question

Merge CS-29's last part into main? It finishes the item: the Viewer keeps turning shadows and ambient occlusion on for itself, the bare engine keeps both off, and the profile catalog's defaultLook for both changes from on to off, matching your CS-1246 B ('Off by default'). That changes the test snapshot test/__snapshots__/profile.test.ts.snap, which under your CS-980 rule needs a decision. No view or Viewer behavior changes, since every view's look names both.

Its capacity part merged earlier (E-304). This round adds test/defaultLook.test.ts, which pins both sides, with three mutations that each fail it, and updates the engine-profiles plan's defaults table. Green otherwise: no Important, no trust change.

Rule basis: blast-radius. Reversibility: two-way.

## Options and recommendation

- A. A. Merge it: It joins the next train and merges if green; CS-29 is done.
- B. B. Hold it: The catalog keeps its old defaults and CS-29 stays open.

Recommended: A. Merge it. The snapshot change is exactly your CS-1246 answer, and nothing a user sees changes.

If unanswered by 2026-12-02T12:00:00Z: B. Hold it.

## Answer

Recorded in the front matter once answered.
